import type { Decision, PurchaseIntent } from "./index";

/** Prava sandbox session state as observed by the receipt writer. */
export interface PravaReceiptMeta {
  readonly sessionId: string;
  readonly orderId?: string;
  readonly status: "PENDING" | "COMPLETED" | "DECLINED" | "FAILED";
  /** Reported back to Prava after checkout (`report_status`). */
  readonly reportedOutcome?: "APPROVED" | "DECLINED";
}

/**
 * The durable audit record for one purchase. Links the proposal, the decision trace, and the
 * Prava session that issued the one-time credential. Written only after a real API exchange.
 */
export interface PurchaseReceipt {
  readonly receiptId: string;
  readonly proposalId: string;
  readonly intentHash: `0x${string}`;
  readonly intent: PurchaseIntent;
  readonly decision: Decision;
  readonly prava?: PravaReceiptMeta;
  readonly createdAt: string;
}
