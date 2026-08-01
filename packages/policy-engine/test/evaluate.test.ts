import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { hashPurchaseIntent } from "@pravvar/canon";
import { evaluateIntent } from "../src/index";
import type { RuleTraceEntry } from "../src/index";
import type { Hex } from "viem";
import { activePolicy, emptyLedger, now, NOW_MS, priorIntent, validIntent } from "./helpers";

/**
 * Terminal-state coverage for the pure `evaluateIntent`. Every outcome the engine can emit is
 * exercised, and each decision's trace is shape-asserted. A fixed clock makes duplicate-TTL,
 * expiry, and `evaluatedAt` deterministic.
 */

const opts = { now };

/** Find a rule entry by name in a trace. */
function rule(rules: readonly RuleTraceEntry[], name: string): RuleTraceEntry | undefined {
  return rules.find((r) => r.rule === name);
}

describe("evaluateIntent · decision-trace shape", () => {
  test("Decision carries exactly the top-level fields + reasons", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger(), opts);
    assert.deepEqual(Object.keys(d).sort(), [
      "decision",
      "evaluatedAt",
      "intentHash",
      "policyId",
      "policyVersion",
      "reasons",
      "rules",
    ]);
    assert.equal(d.policyId, "12");
    assert.equal(d.policyVersion, 3);
    assert.equal(d.evaluatedAt, "2026-07-05T20:44:00Z");
  });

  test("intentHash is @pravvar/canon's hashPurchaseIntent over the canonicalized intent (reuse, not reimplementation)", () => {
    const intent = validIntent();
    const d = evaluateIntent(intent, activePolicy(), emptyLedger(), opts);
    const expected = hashPurchaseIntent({
      orgId: intent.orgId,
      agentId: intent.agentId,
      merchantDomain: intent.product.merchantDomain,
      productUrl: intent.product.productUrl,
      category: intent.product.category,
      taskHash: intent.taskHash,
      productHash: intent.product.productHash,
      policyHash: intent.policyHash,
      amountMinor: BigInt(Math.round(intent.amount * 100)),
      maxAmountMinor: intent.maxAmountCents,
      nonce: intent.nonce,
      deadline: intent.deadline,
    });
    assert.equal(d.intentHash, expected);
  });
});

describe("evaluateIntent · REJECTED_MALFORMED (INTENT_CANONICAL)", () => {
  test("missing orgId ⇒ REJECTED_MALFORMED, reasons set, no rules evaluated", () => {
    const d = evaluateIntent(validIntent({ orgId: "" }), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "REJECTED_MALFORMED");
    assert.ok(d.reasons.length > 0);
    assert.equal(d.rules.length, 0);
  });

  test("bad bytes32 taskHash ⇒ REJECTED_MALFORMED", () => {
    const d = evaluateIntent(validIntent({ taskHash: "0x1234" as Hex }), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "REJECTED_MALFORMED");
  });

  test("negative amount ⇒ REJECTED_MALFORMED (fail closed, never a silent approve)", () => {
    const d = evaluateIntent(validIntent({ amount: -1 }), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "REJECTED_MALFORMED");
  });

  test("product with non-URL productUrl ⇒ REJECTED_MALFORMED", () => {
    const intent = validIntent();
    const bad = { ...intent, product: { ...intent.product, productUrl: "not-a-url" } };
    const d = evaluateIntent(bad, activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "REJECTED_MALFORMED");
  });
});

describe("evaluateIntent · BLOCKED_NO_ACTIVE_POLICY (POLICY_LOOKUP)", () => {
  test("missing policy ⇒ BLOCKED_NO_ACTIVE_POLICY, policy.active observed MISSING", () => {
    const d = evaluateIntent(validIntent(), null, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_NO_ACTIVE_POLICY");
    assert.equal(rule(d.rules, "policy.active")?.result, "FAIL");
    assert.equal(rule(d.rules, "policy.active")?.observed, "MISSING");
  });

  test("paused policy ⇒ BLOCKED_NO_ACTIVE_POLICY, observed PAUSED", () => {
    const d = evaluateIntent(validIntent(), activePolicy({ status: "PAUSED" }), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_NO_ACTIVE_POLICY");
    assert.equal(rule(d.rules, "policy.active")?.observed, "PAUSED");
  });

  test("expired policy ⇒ BLOCKED_NO_ACTIVE_POLICY, observed EXPIRED", () => {
    const expired = activePolicy();
    const policy = { ...expired, rules: { ...expired.rules, expiry: "2020-01-01T00:00:00Z" } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_NO_ACTIVE_POLICY");
    assert.equal(rule(d.rules, "policy.active")?.observed, "EXPIRED");
  });
});

describe("evaluateIntent · BLOCKED_DUPLICATE (RULE_EVAL)", () => {
  test("prior intent with same tuple inside TTL ⇒ BLOCKED_DUPLICATE; trace shows the prior", () => {
    const ledger = emptyLedger({ recentIntents: [priorIntent(10)] });
    const d = evaluateIntent(validIntent(), activePolicy(), ledger, opts);
    assert.equal(d.decision, "BLOCKED_DUPLICATE");
    const dup = rule(d.rules, "duplicate.taskHash_merchant_product");
    assert.equal(dup?.result, "FAIL");
    assert.equal(dup?.priorProposalId, "proposal_0");
    // 60m TTL, 10m elapsed ⇒ ~50m = 3000s remaining
    assert.equal(dup?.ttlRemainingSec, 3000);
    // short-circuit: budget must not have been reached
    assert.equal(rule(d.rules, "budget.period"), undefined);
  });

  test("prior intent OUTSIDE TTL does not block ⇒ proceeds to APPROVED", () => {
    const ledger = emptyLedger({ recentIntents: [priorIntent(61)] });
    const d = evaluateIntent(validIntent(), activePolicy(), ledger, opts);
    assert.equal(d.decision, "APPROVED");
  });

  test("same product at a different merchant is NOT a duplicate", () => {
    const prior = priorIntent(5, { merchantDomain: "amazon.com" });
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger({ recentIntents: [prior] }), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

describe("evaluateIntent · BLOCKED_MERCHANT (merchant allow/deny)", () => {
  test("merchant on deny list ⇒ BLOCKED_MERCHANT", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, merchants: { allow: [], deny: ["bhphotovideo.com"] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_MERCHANT");
    assert.equal(rule(d.rules, "merchant.allowDeny")?.matchedList, "deny");
  });

  test("merchant not on non-empty allow list ⇒ BLOCKED_MERCHANT", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, merchants: { allow: ["amazon.com"], deny: [] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_MERCHANT");
    assert.equal(rule(d.rules, "merchant.allowDeny")?.matchedList, "allow");
  });

  test("merchant allow list matching (case/host tolerant) ⇒ APPROVED", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, merchants: { allow: ["BHPHOTOVideo.com"], deny: [] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

describe("evaluateIntent · BLOCKED_AGENT (agent allow/deny)", () => {
  test("agent on deny list ⇒ BLOCKED_AGENT", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, agents: { allowAgentIds: [], denyAgentIds: ["agent_scout"] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_AGENT");
  });

  test("agent not on non-empty allow list ⇒ BLOCKED_AGENT", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, agents: { allowAgentIds: ["agent_procure"], denyAgentIds: [] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_AGENT");
  });
});

describe("evaluateIntent · BLOCKED_CATEGORY (category allow/deny)", () => {
  test("category on deny list ⇒ BLOCKED_CATEGORY", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, categories: { allow: [], deny: ["hardware"] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_CATEGORY");
  });

  test("category not on non-empty allow list ⇒ BLOCKED_CATEGORY", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, categories: { allow: ["software"], deny: [] } } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_CATEGORY");
  });
});

describe("evaluateIntent · BLOCKED_PRICE_BOUND (intent ceiling, anti-inflation)", () => {
  test("amount exceeds maxAmountCents ⇒ BLOCKED_PRICE_BOUND", () => {
    const d = evaluateIntent(validIntent({ amount: 450.0 }), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_PRICE_BOUND");
  });

  test("amount exactly at the ceiling ⇒ APPROVED (boundary)", () => {
    const d = evaluateIntent(validIntent({ amount: 400.0 }), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
  });
});

describe("evaluateIntent · BLOCKED_PER_CALL_CAP / ESCALATED_PER_CALL_CAP", () => {
  test("over per-call cap with BLOCK mode ⇒ BLOCKED_PER_CALL_CAP", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, perCallCap: 100 } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "BLOCKED_PER_CALL_CAP");
  });

  test("over per-call cap with ESCALATE mode ⇒ ESCALATED_PER_CALL_CAP (still withholds spend)", () => {
    const p = activePolicy();
    const policy = {
      ...p,
      rules: { ...p.rules, perCallCap: 100, onPerCallCapExceeded: "ESCALATE" as const },
    };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "ESCALATED_PER_CALL_CAP");
  });
});

describe("evaluateIntent · BLOCKED_BUDGET (period budget)", () => {
  test("spent + amount over budget ⇒ BLOCKED_BUDGET; trace shows observed vs limit", () => {
    const ledger = emptyLedger({ spentInPeriodByAgent: 650.0 });
    const d = evaluateIntent(validIntent(), activePolicy(), ledger, opts);
    assert.equal(d.decision, "BLOCKED_BUDGET");
    const b = rule(d.rules, "budget.period");
    assert.equal(b?.result, "FAIL");
    assert.equal(b?.observed, "1029.00");
    assert.equal(b?.limit, "1000.00");
    assert.equal(b?.currency, "USD");
  });

  test("projected total exactly equal to the limit is allowed (boundary) ⇒ APPROVED", () => {
    const ledger = emptyLedger({ spentInPeriodByAgent: 621.0 });
    const d = evaluateIntent(validIntent(), activePolicy(), ledger, opts);
    assert.equal(d.decision, "APPROVED");
  });
});

describe("evaluateIntent · BLOCKED_REPLAY (nonce freshness)", () => {
  test("nonce already in usedNonces ⇒ BLOCKED_REPLAY", () => {
    const ledger = emptyLedger({ usedNonces: ["1"] });
    const d = evaluateIntent(validIntent(), activePolicy(), ledger, opts);
    assert.equal(d.decision, "BLOCKED_REPLAY");
  });
});

describe("evaluateIntent · ESCALATED_THRESHOLD", () => {
  test("amount above escalateAbove ⇒ ESCALATED_THRESHOLD (withholds spend, routes to approval)", () => {
    const p = activePolicy();
    const policy = { ...p, rules: { ...p.rules, escalateAbove: 100 } };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), opts);
    assert.equal(d.decision, "ESCALATED_THRESHOLD");
  });
});

describe("evaluateIntent · BLOCKED_FAIL_CLOSED (STATE_ASSEMBLY, I2)", () => {
  test("malformed ledger state (recentIntents not an array) ⇒ BLOCKED_FAIL_CLOSED", () => {
    const bad = { spentInPeriodByAgent: 0, recentIntents: undefined } as unknown as ReturnType<typeof emptyLedger>;
    const d = evaluateIntent(validIntent(), activePolicy(), bad, opts);
    assert.equal(d.decision, "BLOCKED_FAIL_CLOSED");
  });

  test("negative spentInPeriodByAgent ⇒ BLOCKED_FAIL_CLOSED", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger({ spentInPeriodByAgent: -5 }), opts);
    assert.equal(d.decision, "BLOCKED_FAIL_CLOSED");
  });
});

describe("evaluateIntent · APPROVED (all rules pass)", () => {
  test("clean intent ⇒ APPROVED; full RULE_EVAL trace with no stubs", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger(), opts);
    assert.equal(d.decision, "APPROVED");
    for (const name of [
      "policy.active",
      "duplicate.taskHash_merchant_product",
      "cooldown.sameMerchant",
      "replay.nonce",
      "merchant.allowDeny",
      "agent.allowDeny",
      "category.allow",
      "vendor.lcbFloor",
      "intent.priceBound",
      "perCall.cap",
      "budget.period",
      "rate.limit",
      "proof.tierRequired",
      "escalate.aboveThreshold",
    ]) {
      const r = rule(d.rules, name);
      assert.equal(r?.result, "PASS", `${name} should PASS`);
      assert.equal(r?.implemented, undefined, `${name} is real, must not carry implemented:false`);
    }
    assert.equal(d.rules.filter((r) => r.implemented === false).length, 0);
    assert.equal(NOW_MS > 0, true);
  });
});
