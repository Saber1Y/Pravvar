import { canonTimestamp, canonUint256, canonUrl, hashPurchaseIntent } from "@pravvar/canon";
import type {
  Decision,
  DecisionOutcome,
  LedgerWindowState,
  Policy,
  PurchaseIntent,
  RuleTraceEntry,
} from "@pravvar/shared-types";
import type { Hex } from "viem";
import { evaluatePolicyActive, evaluateRuleChain } from "./rules";

/**
 * `evaluateIntent` — the pure, deterministic preflight pipeline. No LLM, no I/O, no clock unless
 * injected: given an intent, an active-policy record, and a ledger snapshot it returns a
 * Decision. Fail-closed: any missing/malformed input yields a BLOCKED_* / REJECTED_* outcome —
 * never a silent APPROVE.
 *
 * Pipeline: canonicalize+validate → policy-active lookup → state-assembly guard → RULE_EVAL
 * (the ordered chain in `rules.ts`), short-circuiting on the first fail/escalate with the full
 * partial trace attached.
 */

const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;

export interface EvaluateOptions {
  /** Injectable clock (epoch ms) for deterministic tests. Defaults to `Date.now`. */
  readonly now?: () => number;
}

export function evaluateIntent(
  intent: PurchaseIntent,
  policy: Policy | null | undefined,
  state: LedgerWindowState,
  opts?: EvaluateOptions,
): Decision {
  const nowMs = opts?.now ? opts.now() : Date.now();
  const evaluatedAt = canonTimestamp(new Date(nowMs));
  const policyId = policy?.id ?? "0";
  const policyVersion = policy?.version ?? 0;

  const make = (
    decision: DecisionOutcome,
    intentHash: Hex,
    reasons: string[],
    rules: RuleTraceEntry[],
  ): Decision => ({ decision, intentHash, policyId, policyVersion, evaluatedAt, reasons, rules });

  // 1. INTENT_CANONICAL — validate required fields; compute intentHash via @pravvar/canon.
  const { ok, reasons, intentHash } = validateIntent(intent);
  if (!ok) return make("REJECTED_MALFORMED", intentHash, reasons, []);

  // 2. POLICY_LOOKUP — not ACTIVE / expired / missing ⇒ BLOCKED_NO_ACTIVE_POLICY.
  const pa = evaluatePolicyActive(policy, nowMs);
  const rules: RuleTraceEntry[] = [pa.entry];
  if (!pa.active) {
    return make(
      "BLOCKED_NO_ACTIVE_POLICY",
      intentHash,
      [`no active policy (policy.active observed ${String(pa.entry.observed)})`],
      rules,
    );
  }
  const active = policy as Policy;

  // 3. STATE_ASSEMBLY — malformed ledger window ⇒ fail closed, never evaluate on bad state.
  if (!isValidLedgerState(state)) {
    return make(
      "BLOCKED_FAIL_CLOSED",
      intentHash,
      ["ledger window state missing or malformed — failing closed"],
      rules,
    );
  }

  // 4. RULE_EVAL — the ordered chain, short-circuit on first fail/escalate. Any unexpected throw
  //    is caught and failed closed, never approved.
  try {
    const { outcome, reason } = evaluateRuleChain({ intent, policy: active, state, nowMs }, rules);
    if (outcome) {
      return make(outcome, intentHash, [reason ?? outcome], rules);
    }
    return make(
      "APPROVED",
      intentHash,
      ["all RULE_EVAL rules passed"],
      rules,
    );
  } catch (err) {
    return make(
      "BLOCKED_FAIL_CLOSED",
      intentHash,
      [`rule evaluation threw — failing closed: ${err instanceof Error ? err.message : String(err)}`],
      rules,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// validation (fail-closed boundary — treats input as untrusted at runtime)
// ─────────────────────────────────────────────────────────────────────────────

interface Validation {
  readonly ok: boolean;
  readonly reasons: string[];
  readonly intentHash: Hex;
}

const BYTES32 = /^0x[0-9a-fA-F]{64}$/;

function isBytes32(x: unknown): x is Hex {
  return typeof x === "string" && BYTES32.test(x);
}

function isNonNegUint256(x: unknown): x is bigint {
  if (typeof x !== "bigint") return false;
  try {
    canonUint256(x); // throws if negative or > uint256 max
    return true;
  } catch {
    return false;
  }
}

function isNonEmptyString(x: unknown): boolean {
  return typeof x === "string" && x.trim().length > 0;
}

function isValidUrl(x: unknown): boolean {
  if (typeof x !== "string") return false;
  try {
    canonUrl(x);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate the intent's required fields and compute its intentHash. The engine boundary treats
 * intent input as untrusted, so fields typed as `bigint`/`Hex` are re-checked at runtime; the one
 * cast to `Record<string, unknown>` is exactly to read those fields defensively.
 */
function validateIntent(intent: PurchaseIntent): Validation {
  const reasons: string[] = [];
  if (!intent || typeof intent !== "object") {
    return { ok: false, reasons: ["intent missing or not an object"], intentHash: ZERO_HASH };
  }
  const r = intent as unknown as Record<string, unknown>;

  if (!isNonEmptyString(r.orgId)) reasons.push("orgId is not a non-empty string");
  if (!isNonEmptyString(r.agentId)) reasons.push("agentId is not a non-empty string");
  if (!isNonEmptyString(r.proposalId)) reasons.push("proposalId is not a non-empty string");
  if (!isBytes32(r.taskHash)) reasons.push("taskHash is not a bytes32");
  if (!isBytes32(r.policyHash)) reasons.push("policyHash is not a bytes32");
  if (!isNonNegUint256(r.nonce)) reasons.push("nonce is not a uint256 bigint");
  if (!isNonNegUint256(r.deadline)) reasons.push("deadline is not a uint256 bigint");
  if (!isNonNegUint256(r.maxAmountCents)) reasons.push("maxAmountCents is not a uint256 bigint");
  if (typeof r.amount !== "number" || !Number.isFinite(r.amount) || r.amount < 0) {
    reasons.push("amount is not a finite, non-negative number");
  }
  if (r.currency !== "USD") reasons.push("currency is not USD");

  const product = r.product as Record<string, unknown> | undefined;
  if (!product || typeof product !== "object") {
    reasons.push("product is missing or not an object");
  } else {
    if (!isNonEmptyString(product.title)) reasons.push("product.title is not a non-empty string");
    if (!isNonEmptyString(product.merchantDomain)) reasons.push("product.merchantDomain is not a non-empty string");
    if (!isNonEmptyString(product.merchantName)) reasons.push("product.merchantName is not a non-empty string");
    if (!isValidUrl(product.productUrl)) reasons.push("product.productUrl is not an absolute URL");
    if (!isBytes32(product.productHash)) reasons.push("product.productHash is not a bytes32");
    if (!isNonEmptyString(product.category)) reasons.push("product.category is not a non-empty string");
  }

  return { ok: reasons.length === 0, reasons, intentHash: tryHashIntent(intent) };
}

/** Compute the intentHash via `@pravvar/canon`; return the zero hash if unhashable. */
function tryHashIntent(intent: PurchaseIntent): Hex {
  try {
    return hashPurchaseIntent({
      orgId: intent.orgId.trim(),
      agentId: intent.agentId.trim(),
      merchantDomain: intent.product.merchantDomain.trim().toLowerCase(),
      productUrl: canonUrl(intent.product.productUrl),
      category: intent.product.category.trim().toLowerCase(),
      taskHash: intent.taskHash,
      productHash: intent.product.productHash,
      policyHash: intent.policyHash,
      amountMinor: BigInt(Math.round(intent.amount * 100)),
      maxAmountMinor: intent.maxAmountCents,
      nonce: intent.nonce,
      deadline: intent.deadline,
    });
  } catch {
    return ZERO_HASH;
  }
}

function isValidLedgerState(state: LedgerWindowState): boolean {
  if (!state || typeof state !== "object") return false;
  const s = state as unknown as Record<string, unknown>;
  const spent = s.spentInPeriodByAgent;
  if (typeof spent !== "number" || !Number.isFinite(spent) || spent < 0) return false;
  if (!Array.isArray(s.recentIntents)) return false;
  const calls = s.purchasesInLastHour;
  if (typeof calls !== "number" || !Number.isFinite(calls) || calls < 0) return false;
  const lastByMerchant = s.lastPurchaseByMerchant;
  if (!lastByMerchant || typeof lastByMerchant !== "object" || Array.isArray(lastByMerchant)) return false;
  for (const v of Object.values(lastByMerchant as Record<string, unknown>)) {
    if (typeof v !== "number" || !Number.isFinite(v)) return false;
  }
  if (!Array.isArray(s.usedNonces)) return false;
  return true;
}
