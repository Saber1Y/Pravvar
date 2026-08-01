import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Policy, PurchaseIntent, RecentIntent } from "@pravvar/shared-types";
import {
  fetchWindowMs,
  ledgerWindowFromCommitments,
  emptyLedgerWindow,
  type CommitmentRow,
} from "../src/index";

const NOW_MS = Date.parse("2026-07-05T20:44:00Z");

const iso = (msAgo: number): string => new Date(NOW_MS - msAgo).toISOString();

const intent = (overrides: Partial<PurchaseIntent> = {}): PurchaseIntent => ({
  orgId: "org_design",
  agentId: "agent_scout",
  taskHash: `0x${"11".repeat(32)}`,
  policyHash: `0x${"44".repeat(32)}`,
  product: {
    title: "Dell UltraSharp U2723QE 27\" 4K Monitor",
    merchantDomain: "bhphotovideo.com",
    merchantName: "B&H Photo Video",
    productUrl: "https://www.bhphotovideo.com/c/product/1234/dell-u2723qe.html",
    productHash: `0x${"55".repeat(32)}`,
    category: "hardware",
  },
  amount: 379.0,
  currency: "USD",
  maxAmountCents: 40000n,
  nonce: 1n,
  deadline: 9_999_999_999n,
  proposalId: "proposal_1",
  ...overrides,
});

const policy = (overrides: Partial<Policy> = {}): Policy => ({
  id: "12",
  version: 3,
  status: "ACTIVE",
  rules: {
    budget: { period: "week", limit: 1000, currency: "USD" },
    perCallCap: 1000,
    escalateAbove: 1000,
    categories: { allow: [], deny: [] },
    merchants: { allow: [], deny: [] },
    agents: { allowAgentIds: [], denyAgentIds: [] },
    duplicates: { ttlMin: 60, keys: ["taskHash", "merchant", "product"] },
    cooldowns: { sameMerchantMin: 5 },
    rateLimit: { purchasesPerHour: 40 },
    expiry: "2999-12-31T00:00:00Z",
  },
  ...overrides,
});

function row(overrides: Partial<CommitmentRow> = {}): CommitmentRow {
  return {
    intent_hash: "0xabc123",
    policy_id: "12",
    proposal_id: "proposal_1",
    task_hash: `0x${"11".repeat(32)}`,
    product_hash: `0x${"55".repeat(32)}`,
    merchant_domain: "bhphotovideo.com",
    category: "hardware",
    amount_minor: 37900,
    currency: "USD",
    intent: intent(),
    decision: {
      decision: "APPROVED",
      intentHash: "0xabc123",
      policyId: "12",
      policyVersion: 3,
      evaluatedAt: iso(0),
      reasons: [],
      rules: [],
    },
    committed_at: iso(0),
    ...overrides,
  };
}

describe("ledgerWindowFromCommitments", () => {
  test("empty rows produce the empty window", () => {
    const w = ledgerWindowFromCommitments([], policy(), NOW_MS);
    assert.deepEqual(w, emptyLedgerWindow());
  });

  test("sums spend only inside the budget period (week)", () => {
    const rows = [
      row({ committed_at: iso(60_000) }), // now
      row({ committed_at: iso(2 * 86_400_000) }), // 2d ago — inside a week
      row({ committed_at: iso(10 * 86_400_000) }), // 10d ago — outside
      row({ committed_at: iso(0), intent: intent({ amount: 21 }) }), // second same-policy spend
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.equal(w.spentInPeriodByAgent, 379 + 379 + 21);
  });

  test("counts purchases in the trailing hour for the rate limit", () => {
    const rows = [
      row({ committed_at: iso(10_000) }),
      row({ committed_at: iso(3_600_000) }), // exactly 1h — inside (<=)
      row({ committed_at: iso(3_600_001) }), // just outside
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.equal(w.purchasesInLastHour, 2);
  });

  test("lastPurchaseByMerchant keeps the most recent purchase per merchant", () => {
    const rows = [
      row({ merchant_domain: "amazon.com", committed_at: iso(60_000) }),
      row({ merchant_domain: "amazon.com", committed_at: iso(30_000) }),
      row({ merchant_domain: "bhphotovideo.com", committed_at: iso(90_000) }),
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.equal(w.lastPurchaseByMerchant["amazon.com"], NOW_MS - 30_000);
    assert.equal(w.lastPurchaseByMerchant["bhphotovideo.com"], NOW_MS - 90_000);
  });

  test("usedNonces collects every fetched row's nonce", () => {
    const rows = [
      row({ intent: intent({ nonce: 1n }) }),
      row({ intent: intent({ nonce: 2n }) }),
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.deepEqual(w.usedNonces, ["1", "2"]);
  });

  test("recentIntents keeps only rows within the duplicate TTL", () => {
    const rows = [
      row({ committed_at: iso(10 * 60_000), proposal_id: "p_new" }), // 10m ago — inside 60m TTL
      row({ committed_at: iso(90 * 60_000), proposal_id: "p_old" }), // 90m ago — outside
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.deepEqual(
      w.recentIntents.map((r: RecentIntent) => r.proposalId),
      ["p_new"],
    );
    const recent = w.recentIntents[0];
    assert.equal(recent?.taskHash, `0x${"11".repeat(32)}`);
    assert.equal(recent?.merchantDomain, "bhphotovideo.com");
    assert.equal(recent?.createdAtMs, NOW_MS - 10 * 60_000);
  });

  test("future-dated rows and unparseable timestamps are skipped", () => {
    const rows = [
      row({ committed_at: iso(-5_000) }), // 5s in the future
      row({ committed_at: "not-a-date" }),
      row({ committed_at: iso(60_000) }), // valid
    ];
    const w = ledgerWindowFromCommitments(rows, policy(), NOW_MS);
    assert.equal(w.spentInPeriodByAgent, 379);
    assert.equal(w.purchasesInLastHour, 1);
  });

  test("budget period 'month' (30d) includes spend a week would exclude", () => {
    const tenDaysAgo = row({ committed_at: iso(10 * 86_400_000) });
    const weekly = ledgerWindowFromCommitments([tenDaysAgo], policy(), NOW_MS);
    const monthly = ledgerWindowFromCommitments(
      [tenDaysAgo],
      policy({ rules: { ...policy().rules, budget: { period: "month", limit: 1000, currency: "USD" } } }),
      NOW_MS,
    );
    assert.equal(weekly.spentInPeriodByAgent, 0);
    assert.equal(monthly.spentInPeriodByAgent, 379);
  });

  test("fetchWindowMs is the max of period, TTL, and hour", () => {
    assert.equal(fetchWindowMs(policy()), 7 * 86_400_000); // week beats 60m TTL and hour
    const dailyLongTtl = policy({
      rules: { ...policy().rules, budget: { period: "day", limit: 1000, currency: "USD" }, duplicates: { ttlMin: 2880, keys: [] } },
    });
    assert.equal(fetchWindowMs(dailyLongTtl), 2 * 24 * 3_600_000); // 48h TTL beats day
  });
});
