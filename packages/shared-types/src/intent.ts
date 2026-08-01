import type { Hex } from "viem";

/**
 * The unit of analysis for the Pravvar policy engine: one purchase the scout agent wants to make.
 *
 * Money representations (matching @pravvar/canon's numeric policy):
 *   • `amount`         — DISPLAY units (USD, number). Used by budget / per-call / escalate rules
 *                        and by the decision trace.
 *   • `maxAmountCents` — the ceiling in integer minor units (cents, bigint). Hashed and enforced
 *                        by the price-bound rule so the agent cannot inflate the price it reports.
 */
export interface PurchaseIntent {
  /** Organization that owns the authorizing policy (e.g. "org_design"). */
  readonly orgId: string;
  /** The scout agent requesting the purchase (e.g. "agent_scout"). */
  readonly agentId: string;
  /** Hash of the original natural-language request the agent is fulfilling. */
  readonly taskHash: Hex;
  /** Hash of the authorizing policy (links decision -> policy). */
  readonly policyHash: Hex;
  /** Product the agent discovered and wants to buy. */
  readonly product: ProductSpec;
  /** Display amount in USD. */
  readonly amount: number;
  /** Currency — Pravvar cards are USD today. */
  readonly currency: "USD";
  /** Ceiling in cents (bigint). The price-bound rule enforces `amount <= maxAmountCents`. */
  readonly maxAmountCents: bigint;
  /** Replay protection — must be fresh (not in `LedgerWindowState.usedNonces`). */
  readonly nonce: bigint;
  /** Unix seconds by which this intent is valid. */
  readonly deadline: bigint;
  /** The proposal this intent was built from (surrogate key, for the audit trail). */
  readonly proposalId: string;
}

/** The product an agent discovered (real SerpAPI data mapped into this shape). */
export interface ProductSpec {
  readonly title: string;
  /** Canonical merchant host, e.g. "bhphotovideo.com". The merchant allow/deny rule checks this. */
  readonly merchantDomain: string;
  readonly merchantName: string;
  /** Canonical product URL — a duplicate-key component. */
  readonly productUrl: string;
  /** keccak256 over the merchant + product identity — a duplicate-key component. */
  readonly productHash: Hex;
  /** MCC-style category slug, e.g. "hardware", "software", "snacks". */
  readonly category: string;
}

/**
 * A prior intent still inside its duplicate TTL, supplied for the duplicate rule. Same shape the
 * policy store emits from the `proposals`/`decisions` tables.
 */
export interface RecentIntent {
  readonly proposalId: string;
  readonly taskHash: Hex;
  readonly merchantDomain: string;
  readonly productHash: Hex;
  /** epoch ms the prior intent was created; the TTL is measured from here. */
  readonly createdAtMs: number;
}

/**
 * The read-only ledger snapshot the pure `evaluateIntent` consumes. The caller (policy store)
 * assembles it from whatever store it uses; the engine never touches a database.
 */
export interface LedgerWindowState {
  /** Sum of this agent's spend in the current budget period, DISPLAY units. */
  readonly spentInPeriodByAgent: number;
  /** Prior intents within their duplicate TTL. May be empty; must be an array (fail-closed if not). */
  readonly recentIntents: readonly RecentIntent[];
  /** Last-purchase epoch ms keyed by merchant domain. Absent key => no prior purchase there. */
  readonly lastPurchaseByMerchant: Readonly<Record<string, number>>;
  /** This agent's purchase count in the trailing hour — the rate rule's input. */
  readonly purchasesInLastHour: number;
  /** Nonces already consumed for this agent — the replay rule's input. */
  readonly usedNonces: readonly string[];
  /** Bureau score inject for `vendors.minScoreLCB`. `null`/absent => score unavailable. */
  readonly vendorScore?: {
    readonly vendorId: string;
    readonly lcb: number;
    readonly score: number;
    readonly sigma: number;
    readonly computedAtMs: number;
    readonly available: boolean;
  } | null;
  /** Highest proof tier the system can evaluate today. Defaults to 0 when omitted. */
  readonly availableProofTier?: number;
}
