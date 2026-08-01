import type {
  DecisionOutcome,
  LedgerWindowState,
  Policy,
  PolicyRules,
  RuleTraceEntry,
  PurchaseIntent,
} from "@pravvar/shared-types";

/**
 * The rule layer for the Pravvar policy engine — all fourteen RULE_EVAL rules in exact order.
 *
 * Everything is pure: the intent, the active policy, and the ledger window are injected. No LLM
 * on the money path (the LLM scouts and compares; these rules decide). Fail-closed: any missing
 * or malformed input yields a BLOCKED_* / REJECTED_* outcome, never a silent APPROVE.
 */

/**
 * Real rules in decision-trace order: `policy.active` then the RULE_EVAL chain.
 * `duplicate.*`'s label derives from the configured keys.
 */
export const IMPLEMENTED_RULES = [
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
] as const;

/** No RULE_EVAL stubs remain. */
export const STUBBED_RULES = [] as const;

/** Minor units (cents) per DISPLAY unit — USD has 2 decimal places. */
const BASE_UNITS_PER_DISPLAY = 100;

/** `Math.round(x * 100)` — compare money as integer cents so float drift can't flip a check. */
function minorUnits(displayAmount: number): number {
  return Math.round(displayAmount * BASE_UNITS_PER_DISPLAY);
}

/** Two-decimal display string for the trace (`3.2` → `"3.20"`, `25` → `"25.00"`). */
function money(displayAmount: number): string {
  return displayAmount.toFixed(2);
}

// ─────────────────────────────────────────────────────────────────────────────
// policy.active (policy must exist, be ACTIVE, and not expired)
// ─────────────────────────────────────────────────────────────────────────────

export interface PolicyActiveResult {
  readonly active: boolean;
  readonly entry: RuleTraceEntry;
}

/**
 * Active only if `status === "ACTIVE"` AND `expiry` has not passed. A missing policy or an
 * unparseable expiry is treated as inactive (fail-closed) — never fail-open to ACTIVE.
 */
export function evaluatePolicyActive(policy: Policy | null | undefined, nowMs: number): PolicyActiveResult {
  if (!policy) {
    return { active: false, entry: { rule: "policy.active", result: "FAIL", observed: "MISSING" } };
  }
  const expiryMs = Date.parse(policy.rules.expiry);
  const expired = Number.isNaN(expiryMs) || expiryMs <= nowMs;
  const active = policy.status === "ACTIVE" && !expired;
  const observed = policy.status !== "ACTIVE" ? policy.status : expired ? "EXPIRED" : "ACTIVE";
  return { active, entry: { rule: "policy.active", result: active ? "PASS" : "FAIL", observed } };
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE_EVAL chain — one ordered pass over the rules, short-circuit on first fail
// ─────────────────────────────────────────────────────────────────────────────

/** Everything a RULE_EVAL rule may read. Assembled once by the engine, passed to every rule. */
interface RuleContext {
  readonly intent: PurchaseIntent;
  readonly policy: Policy;
  readonly state: LedgerWindowState;
  readonly nowMs: number;
}

/** A rule's verdict. `outcome === null` ⇒ the rule passed, evaluation continues. */
interface RuleOutcome {
  readonly entry: RuleTraceEntry;
  readonly outcome: DecisionOutcome | null;
  readonly reason?: string;
}

type RuleFn = (ctx: RuleContext) => RuleOutcome;

function pass(rule: string, extra: Omit<RuleTraceEntry, "rule" | "result"> = {}): RuleOutcome {
  return { entry: { rule, result: "PASS", ...extra }, outcome: null };
}

function halt(
  rule: string,
  outcome: DecisionOutcome,
  reason: string,
  extra: Omit<RuleTraceEntry, "rule" | "result"> = {},
): RuleOutcome {
  return { entry: { rule, result: "FAIL", ...extra }, outcome, reason };
}

/** Normalize a merchant identity for comparisons (lowercase host, no scheme/path). */
function merchantKey(merchantDomain: string): string {
  const raw = merchantDomain.trim().toLowerCase();
  return raw.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

/** Trace label — `duplicate.` + the configured key tuple. */
export function duplicateRuleName(policy: Policy): string {
  return `duplicate.${policy.rules.duplicates.keys.join("_")}`;
}

// duplicate: same taskHash + merchant + productHash within TTL → BLOCKED_DUPLICATE
const ruleDuplicate: RuleFn = ({ intent, policy, state, nowMs }) => {
  const rule = duplicateRuleName(policy);
  const ttlMs = policy.rules.duplicates.ttlMin * 60_000;
  const taskHash = intent.taskHash.toLowerCase();
  const productHash = intent.product.productHash.toLowerCase();
  const merchant = merchantKey(intent.product.merchantDomain);

  for (const prior of state.recentIntents) {
    const ageMs = nowMs - prior.createdAtMs;
    const withinTtl = ageMs >= 0 && ageMs < ttlMs;
    if (!withinTtl) continue;
    const sameTuple =
      prior.taskHash.toLowerCase() === taskHash &&
      merchantKey(prior.merchantDomain) === merchant &&
      prior.productHash.toLowerCase() === productHash;
    if (sameTuple) {
      const ttlRemainingSec = Math.max(0, Math.ceil((prior.createdAtMs + ttlMs - nowMs) / 1000));
      return halt(
        rule,
        "BLOCKED_DUPLICATE",
        `duplicate of ${prior.proposalId} within ${policy.rules.duplicates.ttlMin}m TTL (${ttlRemainingSec}s remaining)`,
        { priorProposalId: prior.proposalId, ttlRemainingSec },
      );
    }
  }
  return pass(rule);
};

// cooldown: minimum time between purchases at the SAME merchant → BLOCKED_COOLDOWN
const ruleCooldown: RuleFn = ({ intent, policy, state, nowMs }) => {
  const rule = "cooldown.sameMerchant";
  const windowSec = policy.rules.cooldowns.sameMerchantMin * 60;
  const merchant = merchantKey(intent.product.merchantDomain);
  const last = state.lastPurchaseByMerchant[merchant];
  if (typeof last !== "number" || !Number.isFinite(last)) {
    return pass(rule, { limit: windowSec }); // no prior purchase at this merchant
  }
  const elapsedSec = Math.floor((nowMs - last) / 1000);
  if (nowMs - last >= windowSec * 1000) {
    return pass(rule, { observed: elapsedSec, limit: windowSec });
  }
  const cooldownRemainingSec = Math.max(0, Math.ceil((last + windowSec * 1000 - nowMs) / 1000));
  return halt(
    rule,
    "BLOCKED_COOLDOWN",
    `same-merchant cooldown not elapsed: ${cooldownRemainingSec}s remaining of a ${policy.rules.cooldowns.sameMerchantMin}m window`,
    { observed: Math.max(0, elapsedSec), limit: windowSec, cooldownRemainingSec },
  );
};

// replay: the intent nonce must be fresh → BLOCKED_REPLAY
const ruleReplayNonce: RuleFn = ({ intent, state }) => {
  const rule = "replay.nonce";
  const nonce = intent.nonce.toString();
  if (state.usedNonces.includes(nonce)) {
    return halt(rule, "BLOCKED_REPLAY", `nonce ${nonce} already consumed`, { observed: nonce });
  }
  return pass(rule, { observed: nonce });
};

// merchant: not on deny / not on allow list → BLOCKED_MERCHANT
const ruleMerchant: RuleFn = ({ intent, policy }) => {
  const rule = "merchant.allowDeny";
  const merchant = merchantKey(intent.product.merchantDomain);
  const deny = policy.rules.merchants.deny.map(merchantKey);
  const allow = policy.rules.merchants.allow.map(merchantKey);
  if (deny.includes(merchant)) {
    return halt(rule, "BLOCKED_MERCHANT", `merchant ${merchant} is on the deny list`, {
      observed: merchant,
      matchedList: "deny",
    });
  }
  if (allow.length > 0 && !allow.includes(merchant)) {
    return halt(rule, "BLOCKED_MERCHANT", `merchant ${merchant} is not on the (non-empty) allow list`, {
      observed: merchant,
      matchedList: "allow",
    });
  }
  return pass(rule, { observed: merchant });
};

// agent: requesting agent blocked / not allowed → BLOCKED_AGENT
const ruleAgent: RuleFn = ({ intent, policy }) => {
  const rule = "agent.allowDeny";
  const agent = intent.agentId;
  const { allowAgentIds, denyAgentIds } = policy.rules.agents;
  if (denyAgentIds.includes(agent)) {
    return halt(rule, "BLOCKED_AGENT", `agent ${agent} is on the deny list`, {
      observed: agent,
      matchedList: "deny",
    });
  }
  if (allowAgentIds.length > 0 && !allowAgentIds.includes(agent)) {
    return halt(rule, "BLOCKED_AGENT", `agent ${agent} is not on the (non-empty) allow list`, {
      observed: agent,
      matchedList: "allow",
    });
  }
  return pass(rule, { observed: agent });
};

// category: category not allowed → BLOCKED_CATEGORY
const ruleCategory: RuleFn = ({ intent, policy }) => {
  const rule = "category.allow";
  const norm = (s: string): string => s.trim().toLowerCase();
  const category = norm(intent.product.category);
  const deny = policy.rules.categories.deny.map(norm);
  const allow = policy.rules.categories.allow.map(norm);
  if (deny.includes(category)) {
    return halt(rule, "BLOCKED_CATEGORY", `category "${category}" is on the deny list`, {
      observed: category,
      matchedList: "deny",
    });
  }
  if (allow.length > 0 && !allow.includes(category)) {
    return halt(rule, "BLOCKED_CATEGORY", `category "${category}" is not on the (non-empty) allow list`, {
      observed: category,
      matchedList: "allow",
    });
  }
  return pass(rule, { observed: category });
};

// price bound: amount must not exceed the intent's own ceiling (anti-inflation) → BLOCKED_PRICE_BOUND
const rulePriceBound: RuleFn = ({ intent, policy }) => {
  const rule = "intent.priceBound";
  const currency = intent.currency;
  const observed = money(intent.amount);
  const maxDisplay = money(Number(intent.maxAmountCents) / BASE_UNITS_PER_DISPLAY);
  if (BigInt(minorUnits(intent.amount)) > intent.maxAmountCents) {
    return halt(
      rule,
      "BLOCKED_PRICE_BOUND",
      `amount ${observed} exceeds the intent's own ceiling ${maxDisplay} ${currency}`,
      { observed, limit: maxDisplay, currency },
    );
  }
  return pass(rule, { observed, limit: maxDisplay, currency });
};

// per-call cap: per-purchase cap exceeded → ESCALATED or BLOCKED, per policy
const rulePerCallCap: RuleFn = ({ intent, policy }) => {
  const rule = "perCall.cap";
  const currency = intent.currency;
  const cap = policy.rules.perCallCap;
  const observed = money(intent.amount);
  const limit = money(cap);
  if (minorUnits(intent.amount) > minorUnits(cap)) {
    const mode = policy.rules.onPerCallCapExceeded ?? "BLOCK";
    const outcome = mode === "ESCALATE" ? "ESCALATED_PER_CALL_CAP" : "BLOCKED_PER_CALL_CAP";
    return halt(
      rule,
      outcome,
      `per-purchase cap exceeded: ${observed} > ${limit} ${currency} (policy onPerCallCapExceeded ⇒ ${mode})`,
      { observed, limit, currency },
    );
  }
  return pass(rule, { observed, limit, currency });
};

// budget.period: spentInPeriod + amount vs budget.limit → BLOCKED_BUDGET
const ruleBudgetPeriod: RuleFn = ({ intent, policy, state }) => {
  const rule = "budget.period";
  const limit = policy.rules.budget.limit;
  const currency = policy.rules.budget.currency;
  const projected = state.spentInPeriodByAgent + intent.amount;
  const observed = money(projected);
  const formatted = money(limit);
  if (minorUnits(projected) > minorUnits(limit)) {
    return halt(rule, "BLOCKED_BUDGET", `budget exceeded: projected ${observed} > ${formatted} ${currency}`, {
      observed,
      limit: formatted,
      currency,
    });
  }
  return pass(rule, { observed, limit: formatted, currency });
};

// rate limit: purchases in last hour + 1 vs cap → BLOCKED_RATE
const ruleRateLimit: RuleFn = ({ policy, state }) => {
  const rule = "rate.limit";
  const cap = policy.rules.rateLimit.purchasesPerHour;
  const projected = state.purchasesInLastHour + 1;
  if (projected > cap) {
    return halt(rule, "BLOCKED_RATE", `rate limit exceeded: this purchase is #${projected} in the last hour, cap ${cap}/h`, {
      observed: projected,
      limit: cap,
    });
  }
  return pass(rule, { observed: projected, limit: cap });
};

// escalate-above threshold: amount > escalateAbove → ESCALATED_THRESHOLD
const ruleEscalateAbove: RuleFn = ({ intent, policy }) => {
  const rule = "escalate.aboveThreshold";
  const currency = intent.currency;
  const threshold = policy.rules.escalateAbove;
  const observed = money(intent.amount);
  const limit = money(threshold);
  if (minorUnits(intent.amount) > minorUnits(threshold)) {
    return halt(
      rule,
      "ESCALATED_THRESHOLD",
      `amount ${observed} is above the escalate-above threshold ${limit} ${currency} — routed to approval`,
      { observed, limit, currency },
    );
  }
  return pass(rule, { observed, limit, currency });
};

// ── vendor.lcbFloor (bureau score inject) → BLOCKED_VENDOR_RISK | ESCALATED_VENDOR_RISK ──────

const ruleVendorLcbFloor: RuleFn = ({ policy, state, nowMs }) => {
  const rule = "vendor.lcbFloor";
  const vendors = policy.rules.vendors;
  if (!vendors || typeof vendors.minScoreLCB !== "number") {
    return pass(rule, { note: "NO_VENDOR_FLOOR" });
  }
  const floor = vendors.minScoreLCB;
  const onBelow = vendors.onBelowFloor === "ESCALATE" ? "ESCALATE" : "BLOCK";
  const onUnavail = vendors.onScoreUnavailable ?? "BLOCK";
  const score = state.vendorScore;

  if (!score || !score.available) {
    if (onUnavail === "ESCALATE") {
      return halt(rule, "ESCALATED_VENDOR_RISK", "vendor score unavailable — escalated per policy", {
        limit: floor,
        note: "SCORE_UNAVAILABLE",
      });
    }
    return halt(rule, "BLOCKED_VENDOR_RISK", "vendor score unavailable — blocked per policy", {
      limit: floor,
      note: "SCORE_UNAVAILABLE",
    });
  }

  const maxAgeH = vendors.staleScoreMaxAgeH;
  if (typeof maxAgeH === "number" && maxAgeH >= 0) {
    const ageH = (nowMs - score.computedAtMs) / 3_600_000;
    if (ageH > maxAgeH) {
      if (onUnavail === "ESCALATE") {
        return halt(rule, "ESCALATED_VENDOR_RISK", `vendor score stale (${ageH.toFixed(1)}h > ${maxAgeH}h)`, {
          observed: score.lcb,
          limit: floor,
          raw: score.score,
          sigma: score.sigma,
          note: "SCORE_STALE",
        });
      }
      if (onUnavail !== "USE_STALE") {
        return halt(rule, "BLOCKED_VENDOR_RISK", `vendor score stale (${ageH.toFixed(1)}h > ${maxAgeH}h)`, {
          observed: score.lcb,
          limit: floor,
          raw: score.score,
          sigma: score.sigma,
          note: "SCORE_STALE",
        });
      }
      // USE_STALE: continue with the snapshot despite age
    }
  }

  if (score.lcb < floor) {
    if (onBelow === "ESCALATE") {
      return halt(
        rule,
        "ESCALATED_VENDOR_RISK",
        `vendor LCB ${score.lcb.toFixed(4)} below floor ${floor}`,
        { observed: score.lcb, limit: floor, raw: score.score, sigma: score.sigma },
      );
    }
    return halt(
      rule,
      "BLOCKED_VENDOR_RISK",
      `vendor LCB ${score.lcb.toFixed(4)} below floor ${floor}`,
      { observed: score.lcb, limit: floor, raw: score.score, sigma: score.sigma },
    );
  }
  return pass(rule, {
    observed: score.lcb,
    limit: floor,
    raw: score.score,
    sigma: score.sigma,
  });
};

// ── proof.tierRequired → ESCALATED_PROOF_TIER when required > available ───────────────────

/** Required proof tier for a display amount given optional policy.proof. */
export function requiredProofTier(
  amount: number,
  proof: PolicyRules["proof"] | undefined,
): number {
  if (!proof) return 0;
  let required = typeof proof.defaultTier === "number" ? proof.defaultTier : 0;
  for (const row of proof.requireTierAbove ?? []) {
    if (amount > row.amount && row.tier > required) required = row.tier;
  }
  return required;
}

const ruleProofTier: RuleFn = ({ intent, policy, state }) => {
  const rule = "proof.tierRequired";
  const required = requiredProofTier(intent.amount, policy.rules.proof);
  const available = typeof state.availableProofTier === "number" ? state.availableProofTier : 0;
  if (required > available) {
    return halt(
      rule,
      "ESCALATED_PROOF_TIER",
      `required proof tier T${required} exceeds available T${available} — escalate for higher-tier verify`,
      { observed: available, limit: required },
    );
  }
  return pass(rule, { observed: available, limit: required });
};

type ChainStep = { readonly kind: "rule"; readonly fn: RuleFn };

/**
 * The RULE_EVAL chain in order. Order is load-bearing: short-circuit is deterministic (an intent
 * that violates two rules fails on the earlier one).
 */
const RULE_EVAL_CHAIN: readonly ChainStep[] = [
  { kind: "rule", fn: ruleDuplicate },
  { kind: "rule", fn: ruleCooldown },
  { kind: "rule", fn: ruleReplayNonce },
  { kind: "rule", fn: ruleMerchant },
  { kind: "rule", fn: ruleAgent },
  { kind: "rule", fn: ruleCategory },
  { kind: "rule", fn: ruleVendorLcbFloor },
  { kind: "rule", fn: rulePriceBound },
  { kind: "rule", fn: rulePerCallCap },
  { kind: "rule", fn: ruleBudgetPeriod },
  { kind: "rule", fn: ruleRateLimit },
  { kind: "rule", fn: ruleProofTier },
  { kind: "rule", fn: ruleEscalateAbove },
] as const;

/**
 * Run the ordered RULE_EVAL chain, appending each rule's trace entry to `rules` as it goes.
 * Returns the first terminal `outcome` (short-circuit), or `null` if every rule passed.
 */
export function evaluateRuleChain(
  ctx: RuleContext,
  rules: RuleTraceEntry[],
): { outcome: DecisionOutcome | null; reason?: string } {
  for (const step of RULE_EVAL_CHAIN) {
    const res = step.fn(ctx);
    rules.push(res.entry);
    if (res.outcome) {
      return res.reason === undefined ? { outcome: res.outcome } : { outcome: res.outcome, reason: res.reason };
    }
  }
  return { outcome: null };
}

export type { RuleContext };
