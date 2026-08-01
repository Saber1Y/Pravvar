import type { Decision, PurchaseIntent } from "./index";

/** Lifecycle of a proposal in the agent -> policy -> Prava -> receipt flow. */
export type ProposalStatus =
  | "DRAFT"
  | "PENDING"
  | "ALLOWED"
  | "BLOCKED"
  | "ESCALATED"
  | "CARD_ISSUED"
  | "COMPLETED"
  | "REJECTED"
  | "FAILED";

/** A product the scout agent found via real discovery (SerpAPI), before selection. */
export interface ScoredProduct {
  readonly rank: number;
  readonly title: string;
  readonly price: number;
  readonly currency: "USD";
  readonly merchant: string;
  readonly merchantDomain: string;
  readonly url: string;
  readonly rating?: number;
  readonly reviews?: number;
  readonly category: string;
  /** LLM reasoning for why this product ranks where it does. */
  readonly reasoning: string;
}

/** A proposal: the agent's discovered candidates + the intent + the policy decision on it. */
export interface Proposal {
  readonly id: string;
  /** The natural-language request the agent is fulfilling. */
  readonly request: string;
  readonly products: readonly ScoredProduct[];
  readonly selected?: ScoredProduct;
  readonly intent?: PurchaseIntent;
  readonly decision?: Decision;
  readonly status: ProposalStatus;
  readonly createdAt: string;
  /** Human-readable agent reasoning for the top pick. */
  readonly agentReasoning?: string;
}
