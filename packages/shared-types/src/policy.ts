/** §policies.status. */
export type PolicyStatus = "ACTIVE" | "PAUSED" | "REVOKED" | "EXPIRED";

/** How a policy resolves a per-purchase-cap breach ("ESCALATED or BLOCKED, per policy"). */
export type OnPerCallCapExceeded = "ESCALATE" | "BLOCK";

/** How a policy resolves a vendor LCB floor breach. */
export type OnBelowFloor = "BLOCK" | "ESCALATE";

/** How a policy resolves a missing/stale vendor score. */
export type OnScoreUnavailable = "BLOCK" | "ESCALATE" | "USE_STALE";

/** Rolling budget window. */
export type BudgetPeriod = "day" | "week" | "month";

/**
 * The rules JSON the deterministic engine reads. Naming is Pravvar-commerce-specific: the merchant
 * allow/deny list is the vendor allowlist; categories are MCC-style slugs; the budget is a rolling
 * period rather than a per-day cap.
 */
export interface PolicyRules {
  /** Rolling budget for this policy, DISPLAY units of `currency`. */
  readonly budget: {
    readonly period: BudgetPeriod;
    readonly limit: number;
    readonly currency: "USD";
  };
  /** Max spend for a single purchase, DISPLAY units. */
  readonly perCallCap: number;
  /** Per-policy resolution of a per-purchase-cap breach. Default `"BLOCK"`. */
  readonly onPerCallCapExceeded?: OnPerCallCapExceeded;
  /** Spends strictly above this route to human approval. DISPLAY units. */
  readonly escalateAbove: number;
  /** Category allow/deny slugs. Empty `allow` => all categories allowed. */
  readonly categories: {
    readonly allow: readonly string[];
    readonly deny: readonly string[];
  };
  /** Merchant-domain allow/deny. Empty `allow` => all merchants allowed. */
  readonly merchants: {
    readonly allow: readonly string[];
    readonly deny: readonly string[];
  };
  /** Agent-id allow/deny. Ids are the canonical agent string ids. */
  readonly agents: {
    readonly allowAgentIds: readonly string[];
    readonly denyAgentIds: readonly string[];
  };
  /** Duplicate detection: a repeat of the key tuple within TTL counts as a duplicate. */
  readonly duplicates: {
    readonly ttlMin: number;
    /** The tuple identifying a duplicate, e.g. ["taskHash", "merchant", "product"]. */
    readonly keys: readonly string[];
  };
  /** Minimum minutes between two purchases at the SAME merchant. */
  readonly cooldowns: {
    readonly sameMerchantMin: number;
  };
  /** Max purchases per rolling hour for this agent. */
  readonly rateLimit: {
    readonly purchasesPerHour: number;
  };
  /** ISO-8601 UTC. The policy is inactive once this instant passes. */
  readonly expiry: string;
  /** Optional vendor risk floor. When omitted, `vendor.lcbFloor` PASSes. */
  readonly vendors?: {
    readonly allow?: readonly string[];
    readonly deny?: readonly string[];
    readonly minScoreLCB: number;
    readonly onBelowFloor?: OnBelowFloor;
    readonly onScoreUnavailable?: OnScoreUnavailable;
    /** Hours a score snapshot may age before treated as unavailable (USE_STALE path). */
    readonly staleScoreMaxAgeH?: number;
  };
  /** Optional proof-tier requirement. When omitted, required tier is 0 (T0). */
  readonly proof?: {
    readonly defaultTier?: number;
    readonly requireTierAbove?: readonly { readonly amount: number; readonly tier: number }[];
  };
}

/** The active-policy record supplied to the engine. */
export interface Policy {
  readonly id: string;
  readonly version: number;
  readonly status: PolicyStatus;
  readonly rules: PolicyRules;
}
