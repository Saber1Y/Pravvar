import type { Hex } from "viem";

/**
 * Terminal decision codes. Fail-closed: every code except APPROVED withholds the spend. An
 * ESCALATED_* outcome also withholds — it routes to the human-approval pipeline, it is NOT an
 * approval.
 */
export type DecisionOutcome =
  | "REJECTED_MALFORMED"
  | "BLOCKED_NO_ACTIVE_POLICY"
  | "BLOCKED_FAIL_CLOSED"
  | "BLOCKED_DUPLICATE"
  | "BLOCKED_COOLDOWN"
  | "BLOCKED_REPLAY"
  | "REJECTED_BINDING"
  | "BLOCKED_MERCHANT"
  | "BLOCKED_AGENT"
  | "BLOCKED_CATEGORY"
  | "BLOCKED_VENDOR_RISK"
  | "ESCALATED_VENDOR_RISK"
  | "BLOCKED_PRICE_BOUND"
  | "BLOCKED_PER_CALL_CAP"
  | "ESCALATED_PER_CALL_CAP"
  | "BLOCKED_BUDGET"
  | "BLOCKED_RATE"
  | "ESCALATED_PROOF_TIER"
  | "ESCALATED_THRESHOLD"
  | "APPROVED";

export type RuleResult = "PASS" | "FAIL";

/** One rule's trace entry. Shape mirrors the untch §8.2 trace adapted to commerce. */
export interface RuleTraceEntry {
  readonly rule: string;
  readonly result: RuleResult;
  /** Present and `false` ONLY on stub rules. Absent on real rules. */
  readonly implemented?: false;

  readonly observed?: string | number;
  readonly limit?: string | number;
  readonly currency?: string;
  readonly raw?: number;
  readonly sigma?: number;
  readonly priorProposalId?: string;
  readonly ttlRemainingSec?: number;
  /** cooldown rule — seconds until the same-merchant cooldown elapses (FAIL only). */
  readonly cooldownRemainingSec?: number;
  /** allow/deny rules — which list matched on a FAIL. */
  readonly matchedList?: "allow" | "deny";
  readonly note?: string;
}

/** The decision object. Consumed unchanged by the store and the receipt writer. */
export interface Decision {
  readonly decision: DecisionOutcome;
  readonly intentHash: Hex;
  readonly policyId: string;
  readonly policyVersion: number;
  readonly evaluatedAt: string;
  readonly reasons: readonly string[];
  readonly rules: readonly RuleTraceEntry[];
}
