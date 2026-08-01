import type { Hex } from "viem";
import type { LedgerWindowState, Policy, PurchaseIntent, RecentIntent } from "@pravvar/shared-types";

/**
 * Shared test fixtures. NOT a `*.test.ts` file, so the runner never executes it directly; the
 * test files import these factories.
 */

/** Fixed evaluation instant. */
export const NOW_MS = Date.parse("2026-07-05T20:44:00Z");
export const now = (): number => NOW_MS;

const b32 = (byte: string): Hex => `0x${byte.repeat(32)}` as Hex;

/** A fully valid purchase intent (all fields set, canonical values). */
export function validIntent(overrides: Partial<PurchaseIntent> = {}): PurchaseIntent {
  return {
    orgId: "org_design",
    agentId: "agent_scout",
    taskHash: b32("11"),
    policyHash: b32("44"),
    product: {
      title: "Dell UltraSharp U2723QE 27\" 4K Monitor",
      merchantDomain: "bhphotovideo.com",
      merchantName: "B&H Photo Video",
      productUrl: "https://www.bhphotovideo.com/c/product/1234/dell-u2723qe.html",
      productHash: b32("55"),
      category: "hardware",
    },
    amount: 379.0,
    currency: "USD",
    maxAmountCents: 40000n,
    nonce: 1n,
    deadline: 9_999_999_999n,
    proposalId: "proposal_1",
    ...overrides,
  };
}

/**
 * An ACTIVE policy with DELIBERATELY GENEROUS thresholds: weekly budget $1000, per-call cap and
 * escalate-above high, all allow/deny lists empty, so a clean `validIntent` (amount $379) sails
 * through as APPROVED. Per-rule tests override just the one field they trip.
 */
export function activePolicy(overrides: Partial<Policy> = {}): Policy {
  return {
    id: "12",
    version: 3,
    status: "ACTIVE",
    rules: {
      budget: { period: "week", limit: 1000, currency: "USD" },
      perCallCap: 1000,
      onPerCallCapExceeded: "BLOCK",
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
  };
}

/** Empty ledger window: nothing spent, no recent intents, no prior merchant purchases, zero rate. */
export function emptyLedger(overrides: Partial<LedgerWindowState> = {}): LedgerWindowState {
  return {
    spentInPeriodByAgent: 0,
    recentIntents: [],
    lastPurchaseByMerchant: {},
    purchasesInLastHour: 0,
    usedNonces: [],
    ...overrides,
  };
}

/** A prior intent record, dedup-matching `validIntent()` by default, created `minutesAgo` ago. */
export function priorIntent(minutesAgo: number, overrides: Partial<RecentIntent> = {}): RecentIntent {
  return {
    proposalId: "proposal_0",
    taskHash: b32("11"),
    merchantDomain: "bhphotovideo.com",
    productHash: b32("55"),
    createdAtMs: NOW_MS - minutesAgo * 60_000,
    ...overrides,
  };
}
