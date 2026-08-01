/**
 * @pravvar/policy-engine — deterministic preflight policy engine.
 *
 * Full RULE_EVAL slice: intent canonicalization/validation, policy-active lookup, all thirteen
 * RULE_EVAL rules (duplicate, cooldown, replay, merchant/agent/category allow-deny, vendor risk
 * floor, price bound, per-call cap, period budget, rate limit, proof tier, escalate-above), and
 * the per-agent concurrency lock. Ledger state is injected on `LedgerWindowState` — this package
 * stays pure (no I/O).
 *
 * Invariants: I1 (no LLM) and I2 (fail closed — never silent APPROVE).
 */
export { evaluateIntent, type EvaluateOptions } from "./evaluate";
export {
  PerAgentLock,
  evaluateIntentSerialized,
  ledgerPartitionKey,
  parseLedgerPartitionKey,
  type Ledger,
  type SerializeOptions,
} from "./concurrency";
export {
  IMPLEMENTED_RULES,
  STUBBED_RULES,
  duplicateRuleName,
  evaluatePolicyActive,
  requiredProofTier,
} from "./rules";
export type {
  Decision,
  DecisionOutcome,
  RuleResult,
  RuleTraceEntry,
  Policy,
  PolicyRules,
  PolicyStatus,
  OnPerCallCapExceeded,
  OnBelowFloor,
  OnScoreUnavailable,
  PurchaseIntent,
  LedgerWindowState,
  RecentIntent,
} from "@pravvar/shared-types";
