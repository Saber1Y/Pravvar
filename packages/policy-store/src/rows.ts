import type { Decision, PurchaseIntent } from "@pravvar/shared-types";

/**
 * Row shapes for the Supabase tables. The jsonb columns carry the domain objects as-is; the
 * denormalized scalar columns (`merchant_domain`, `task_hash`, `product_hash`, `amount_minor`) are
 * what the ledger-window queries filter and sum without parsing JSON server-side.
 */

export interface CommitmentRow {
  readonly intent_hash: string;
  readonly policy_id: string;
  readonly proposal_id: string;
  readonly task_hash: string;
  readonly product_hash: string;
  readonly merchant_domain: string;
  readonly category: string;
  readonly amount_minor: number;
  readonly currency: string;
  readonly intent: PurchaseIntent;
  readonly decision: Decision;
  readonly committed_at: string;
}

/** Build the row for an APPROVED commitment. `committed_at` is the evaluation instant. */
export function commitmentRowFromDecision(
  policyId: string,
  intent: PurchaseIntent,
  decision: Decision,
): CommitmentRow {
  return {
    intent_hash: decision.intentHash.toLowerCase(),
    policy_id: policyId,
    proposal_id: intent.proposalId,
    task_hash: intent.taskHash.toLowerCase(),
    product_hash: intent.product.productHash.toLowerCase(),
    merchant_domain: intent.product.merchantDomain.trim().toLowerCase(),
    category: intent.product.category.trim().toLowerCase(),
    amount_minor: Math.round(intent.amount * 100),
    currency: intent.currency,
    intent,
    decision,
    committed_at: decision.evaluatedAt,
  };
}
