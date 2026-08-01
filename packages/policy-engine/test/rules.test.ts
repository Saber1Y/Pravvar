import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { evaluateIntent, evaluateIntentSerialized } from "../src/index";
import type { Ledger, Policy, PolicyRules, RuleTraceEntry } from "../src/index";
import { activePolicy, emptyLedger, now, NOW_MS, validIntent } from "./helpers";

/**
 * Per-rule coverage for the RULE_EVAL chain — cooldown, merchant allow/deny, agent allow/deny,
 * category allow/deny, price bound, per-call cap, rate limit, replay/nonce, and escalate-above —
 * each with a case that blocks/escalates it and a case that passes it, asserting the trace
 * entry's shape and values. Plus order-correctness tests: an intent that violates two rules must
 * fail on the EARLIER rule (proving short-circuit order, not just "a" failure).
 *
 * A fixed clock (`now` = `2026-07-05T20:44:00Z`) makes cooldown remaining, rate, and
 * `evaluatedAt` deterministic.
 */

const opts = { now };

function rule(rules: readonly RuleTraceEntry[], name: string): RuleTraceEntry | undefined {
  return rules.find((r) => r.rule === name);
}

/** `activePolicy` with specific `rules` fields overridden (merged onto the generous defaults). */
function policyWith(rulesOverrides: Partial<PolicyRules>): Policy {
  const base = activePolicy();
  return { ...base, rules: { ...base.rules, ...rulesOverrides } };
}

// ─────────────────────────────────────────────────────────────────────────────
// cooldown.sameMerchant → BLOCKED_COOLDOWN
// ─────────────────────────────────────────────────────────────────────────────

describe("cooldown.sameMerchant · BLOCKED_COOLDOWN (RULE_EVAL)", () => {
  test("a same-merchant purchase inside the cooldown window ⇒ BLOCKED_COOLDOWN; trace shows remaining", () => {
    const ledger = emptyLedger({ lastPurchaseByMerchant: { "bhphotovideo.com": NOW_MS - 2 * 60_000 } });
    const d = evaluateIntent(validIntent(), policyWith({ cooldowns: { sameMerchantMin: 5 } }), ledger, opts);
    assert.equal(d.decision, "BLOCKED_COOLDOWN");
    const c = rule(d.rules, "cooldown.sameMerchant");
    assert.equal(c?.result, "FAIL");
    assert.equal(c?.cooldownRemainingSec, 180);
    assert.equal(c?.limit, 300);
  });

  test("a same-merchant purchase after the window elapsed ⇒ APPROVED", () => {
    const ledger = emptyLedger({ lastPurchaseByMerchant: { "bhphotovideo.com": NOW_MS - 10 * 60_000 } });
    const d = evaluateIntent(validIntent(), policyWith({ cooldowns: { sameMerchantMin: 5 } }), ledger, opts);
    assert.equal(d.decision, "APPROVED");
    assert.equal(rule(d.rules, "cooldown.sameMerchant")?.result, "PASS");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// merchant.allowDeny → BLOCKED_MERCHANT
// ─────────────────────────────────────────────────────────────────────────────

describe("merchant.allowDeny · BLOCKED_MERCHANT (RULE_EVAL)", () => {
  test("merchant on the deny list ⇒ BLOCKED_MERCHANT; trace shows matchedList deny", () => {
    const merchant = validIntent().product.merchantDomain;
    const d = evaluateIntent(validIntent(), policyWith({ merchants: { allow: [], deny: [merchant] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_MERCHANT");
    const r = rule(d.rules, "merchant.allowDeny");
    assert.equal(r?.result, "FAIL");
    assert.equal(r?.matchedList, "deny");
    assert.equal(r?.observed, "bhphotovideo.com");
  });

  test("merchant not on a non-empty allow list ⇒ BLOCKED_MERCHANT; matchedList allow", () => {
    const d = evaluateIntent(validIntent(), policyWith({ merchants: { allow: ["amazon.com"], deny: [] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_MERCHANT");
    assert.equal(rule(d.rules, "merchant.allowDeny")?.matchedList, "allow");
  });

  test("merchant on the allow list (host-tolerant) ⇒ APPROVED", () => {
    const d = evaluateIntent(
      validIntent(),
      policyWith({ merchants: { allow: ["BHPHOTOVideo.com"], deny: [] } }),
      emptyLedger(),
      opts,
    );
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// agent.allowDeny → BLOCKED_AGENT
// ─────────────────────────────────────────────────────────────────────────────

describe("agent.allowDeny · BLOCKED_AGENT (RULE_EVAL)", () => {
  test("agent on the deny list ⇒ BLOCKED_AGENT; trace shows the agent id + matchedList deny", () => {
    const intent = validIntent({ agentId: "agent_scout" });
    const d = evaluateIntent(intent, policyWith({ agents: { allowAgentIds: [], denyAgentIds: ["agent_scout"] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_AGENT");
    const a = rule(d.rules, "agent.allowDeny");
    assert.equal(a?.result, "FAIL");
    assert.equal(a?.matchedList, "deny");
    assert.equal(a?.observed, "agent_scout");
  });

  test("agent not on a non-empty allow list ⇒ BLOCKED_AGENT; matchedList allow", () => {
    const d = evaluateIntent(validIntent(), policyWith({ agents: { allowAgentIds: ["agent_procure"], denyAgentIds: [] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_AGENT");
    assert.equal(rule(d.rules, "agent.allowDeny")?.matchedList, "allow");
  });

  test("agent on the allow list ⇒ APPROVED", () => {
    const d = evaluateIntent(validIntent(), policyWith({ agents: { allowAgentIds: ["agent_scout"], denyAgentIds: [] } }), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// category.allow → BLOCKED_CATEGORY
// ─────────────────────────────────────────────────────────────────────────────

describe("category.allow · BLOCKED_CATEGORY (RULE_EVAL)", () => {
  test("category on the deny list ⇒ BLOCKED_CATEGORY; matchedList deny", () => {
    const d = evaluateIntent(validIntent(), policyWith({ categories: { allow: [], deny: ["hardware"] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_CATEGORY");
    const c = rule(d.rules, "category.allow");
    assert.equal(c?.matchedList, "deny");
    assert.equal(c?.observed, "hardware");
  });

  test("category not on a non-empty allow list ⇒ BLOCKED_CATEGORY; matchedList allow", () => {
    const d = evaluateIntent(validIntent(), policyWith({ categories: { allow: ["software"], deny: [] } }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_CATEGORY");
    assert.equal(rule(d.rules, "category.allow")?.matchedList, "allow");
  });

  test("category on the allow list (case-insensitive) ⇒ APPROVED", () => {
    const intent = validIntent();
    const cat = { ...intent, product: { ...intent.product, category: "Hardware" } };
    const d = evaluateIntent(cat, policyWith({ categories: { allow: ["hardware"], deny: [] } }), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// intent.priceBound → BLOCKED_PRICE_BOUND (anti-inflation)
// ─────────────────────────────────────────────────────────────────────────────

describe("intent.priceBound · BLOCKED_PRICE_BOUND (RULE_EVAL)", () => {
  test("amount above the intent's own ceiling ⇒ BLOCKED_PRICE_BOUND; trace compares in display units", () => {
    const intent = validIntent({ amount: 450.0, maxAmountCents: 40000n });
    const d = evaluateIntent(intent, activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_PRICE_BOUND");
    const b = rule(d.rules, "intent.priceBound");
    assert.equal(b?.result, "FAIL");
    assert.equal(b?.observed, "450.00");
    assert.equal(b?.limit, "400.00");
    assert.equal(b?.currency, "USD");
    // short-circuit: nothing after price-bound was reached
    assert.equal(rule(d.rules, "perCall.cap"), undefined);
  });

  test("amount at/under the intent's own ceiling ⇒ APPROVED", () => {
    const intent = validIntent({ amount: 399.99, maxAmountCents: 40000n });
    const d = evaluateIntent(intent, activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// perCall.cap → BLOCKED_PER_CALL_CAP | ESCALATED_PER_CALL_CAP (per policy)
// ─────────────────────────────────────────────────────────────────────────────

describe("perCall.cap · BLOCKED/ESCALATED_PER_CALL_CAP (RULE_EVAL)", () => {
  const overCap = validIntent({ amount: 250.0, maxAmountCents: 40000_00n });

  test("over cap with onPerCallCapExceeded BLOCK ⇒ BLOCKED_PER_CALL_CAP; trace shows amount vs cap", () => {
    const d = evaluateIntent(overCap, policyWith({ perCallCap: 200.0, onPerCallCapExceeded: "BLOCK" }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_PER_CALL_CAP");
    const p = rule(d.rules, "perCall.cap");
    assert.equal(p?.result, "FAIL");
    assert.equal(p?.observed, "250.00");
    assert.equal(p?.limit, "200.00");
    assert.equal(p?.currency, "USD");
  });

  test("over cap with onPerCallCapExceeded ESCALATE ⇒ ESCALATED_PER_CALL_CAP (result still FAIL)", () => {
    const d = evaluateIntent(overCap, policyWith({ perCallCap: 200.0, onPerCallCapExceeded: "ESCALATE" }), emptyLedger(), opts);
    assert.equal(d.decision, "ESCALATED_PER_CALL_CAP");
    assert.equal(rule(d.rules, "perCall.cap")?.result, "FAIL");
  });

  test("over cap with onPerCallCapExceeded omitted ⇒ defaults to BLOCK (conservative)", () => {
    const base = activePolicy();
    const { onPerCallCapExceeded: _omit, ...rulesNoMode } = base.rules;
    const policyNoMode: Policy = { ...base, rules: { ...rulesNoMode, perCallCap: 200.0 } };
    const d = evaluateIntent(overCap, policyNoMode, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_PER_CALL_CAP");
  });

  test("at/under the cap ⇒ APPROVED", () => {
    const d = evaluateIntent(validIntent({ amount: 150.0 }), policyWith({ perCallCap: 200.0 }), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// replay.nonce → BLOCKED_REPLAY
// ─────────────────────────────────────────────────────────────────────────────

describe("replay.nonce · BLOCKED_REPLAY (RULE_EVAL)", () => {
  test("nonce already consumed ⇒ BLOCKED_REPLAY", () => {
    const d = evaluateIntent(validIntent({ nonce: 7n }), activePolicy(), emptyLedger({ usedNonces: ["7"] }), opts);
    assert.equal(d.decision, "BLOCKED_REPLAY");
    assert.equal(rule(d.rules, "replay.nonce")?.result, "FAIL");
  });

  test("fresh nonce ⇒ APPROVED", () => {
    const d = evaluateIntent(validIntent({ nonce: 7n }), activePolicy(), emptyLedger({ usedNonces: ["6"] }), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// rate.limit → BLOCKED_RATE
// ─────────────────────────────────────────────────────────────────────────────

describe("rate.limit · BLOCKED_RATE (RULE_EVAL)", () => {
  test("this purchase would exceed purchasesPerHour ⇒ BLOCKED_RATE; trace shows projected count vs cap", () => {
    const d = evaluateIntent(validIntent(), policyWith({ rateLimit: { purchasesPerHour: 40 } }), emptyLedger({ purchasesInLastHour: 40 }), opts);
    assert.equal(d.decision, "BLOCKED_RATE");
    const r = rule(d.rules, "rate.limit");
    assert.equal(r?.result, "FAIL");
    assert.equal(r?.observed, 41); // this purchase is #41 in the last hour
    assert.equal(r?.limit, 40);
  });

  test("this purchase lands exactly on the cap (boundary) ⇒ APPROVED", () => {
    const d = evaluateIntent(validIntent(), policyWith({ rateLimit: { purchasesPerHour: 40 } }), emptyLedger({ purchasesInLastHour: 39 }), opts);
    assert.equal(d.decision, "APPROVED");
    assert.equal(rule(d.rules, "rate.limit")?.observed, 40); // the 40th purchase, == cap, allowed
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// escalate.aboveThreshold → ESCALATED_THRESHOLD
// ─────────────────────────────────────────────────────────────────────────────

describe("escalate.aboveThreshold · ESCALATED_THRESHOLD (RULE_EVAL)", () => {
  test("amount above escalateAbove ⇒ ESCALATED_THRESHOLD; trace shows amount vs threshold", () => {
    const intent = validIntent({ amount: 600.0, maxAmountCents: 40000_00n });
    const d = evaluateIntent(intent, policyWith({ escalateAbove: 500.0 }), emptyLedger(), opts);
    assert.equal(d.decision, "ESCALATED_THRESHOLD");
    const e = rule(d.rules, "escalate.aboveThreshold");
    assert.equal(e?.result, "FAIL");
    assert.equal(e?.observed, "600.00");
    assert.equal(e?.limit, "500.00");
    assert.equal(e?.currency, "USD");
  });

  test("amount at/under escalateAbove ⇒ APPROVED", () => {
    const intent = validIntent({ amount: 400.0, maxAmountCents: 40000_00n });
    const d = evaluateIntent(intent, policyWith({ escalateAbove: 500.0 }), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });

  test("an ESCALATED outcome withholds — it does NOT commit to the ledger", async () => {
    let commits = 0;
    const ledger: Ledger = {
      read: () => emptyLedger(),
      commitApproved: () => {
        commits += 1;
      },
    };
    const intent = validIntent({ amount: 600.0, maxAmountCents: 40000_00n });
    const d = await evaluateIntentSerialized(intent, policyWith({ escalateAbove: 500.0 }), ledger, opts);
    assert.equal(d.decision, "ESCALATED_THRESHOLD");
    assert.equal(commits, 0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ORDER CORRECTNESS — an intent that violates two rules fails on the EARLIER rule
// ─────────────────────────────────────────────────────────────────────────────

describe("RULE_EVAL order · short-circuit picks the earlier rule", () => {
  test("cooldown (earlier) beats budget (later): both would fail ⇒ BLOCKED_COOLDOWN, budget not reached", () => {
    const ledger = emptyLedger({
      lastPurchaseByMerchant: { "bhphotovideo.com": NOW_MS - 60_000 }, // 1 min ago < 5 min cooldown
      spentInPeriodByAgent: 10_000, // ≫ budget 1000
    });
    const intent = validIntent({ amount: 500.0, maxAmountCents: 40000_00n });
    const d = evaluateIntent(intent, activePolicy(), ledger, opts);
    assert.equal(d.decision, "BLOCKED_COOLDOWN");
    assert.equal(rule(d.rules, "cooldown.sameMerchant")?.result, "FAIL");
    assert.equal(rule(d.rules, "budget.period"), undefined);
    assert.equal(rule(d.rules, "rate.limit"), undefined);
  });

  test("price-bound (earlier) beats per-call cap and budget (later) ⇒ BLOCKED_PRICE_BOUND", () => {
    const intent = validIntent({ amount: 50_000.0, maxAmountCents: 40000n }); // 50000.00 ≫ 400.00 max
    const ledger = emptyLedger({ spentInPeriodByAgent: 10_000 });
    const d = evaluateIntent(intent, policyWith({ perCallCap: 100.0 }), ledger, opts);
    assert.equal(d.decision, "BLOCKED_PRICE_BOUND");
    assert.equal(rule(d.rules, "perCall.cap"), undefined);
    assert.equal(rule(d.rules, "budget.period"), undefined);
  });

  test("budget (earlier) beats rate and escalate-above (later) ⇒ BLOCKED_BUDGET", () => {
    const ledger = emptyLedger({ spentInPeriodByAgent: 10_000, purchasesInLastHour: 999 });
    const intent = validIntent({ amount: 500.0, maxAmountCents: 40000_00n });
    const d = evaluateIntent(intent, policyWith({ escalateAbove: 100.0 }), ledger, opts);
    assert.equal(d.decision, "BLOCKED_BUDGET");
    assert.equal(rule(d.rules, "rate.limit"), undefined);
    assert.equal(rule(d.rules, "escalate.aboveThreshold"), undefined);
  });
});
