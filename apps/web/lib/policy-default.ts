import type { PolicyRules, BudgetPeriod, OnPerCallCapExceeded, OnBelowFloor, OnScoreUnavailable } from "@pravvar/shared-types";

/** A sane starting policy for a new owner: $1000/wk, $500/call, $250 escalation, hourly rate guard. */
export function defaultPolicyRules(): PolicyRules {
  return {
    budget: { period: "week", limit: 1000, currency: "USD" },
    perCallCap: 500,
    onPerCallCapExceeded: "BLOCK",
    escalateAbove: 250,
    categories: { allow: [], deny: [] },
    merchants: { allow: [], deny: [] },
    agents: { allowAgentIds: [], denyAgentIds: [] },
    duplicates: { ttlMin: 1440, keys: ["taskHash", "merchant", "product"] },
    cooldowns: { sameMerchantMin: 60 },
    rateLimit: { purchasesPerHour: 6 },
    expiry: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    vendors: { minScoreLCB: 0, onBelowFloor: "BLOCK", onScoreUnavailable: "BLOCK" },
    proof: { defaultTier: 0 },
  };
}

export const BUDGET_PERIODS: readonly BudgetPeriod[] = ["day", "week", "month"];
export const CAP_MODES: readonly OnPerCallCapExceeded[] = ["BLOCK", "ESCALATE"];
export const FLOOR_MODES: readonly OnBelowFloor[] = ["BLOCK", "ESCALATE"];
export const SCORE_MODES: readonly OnScoreUnavailable[] = ["BLOCK", "ESCALATE", "USE_STALE"];
