/**
 * Prava REST API types — typed from the official docs (docs.prava.space). Only the endpoints the
 * Pravvar checkout step needs are wrapped: create session (standard checkout or mandate setup),
 * list/get mandates, charge a mandate (mint credentials), report a charge, session payment result,
 * and revoke. All monetary fields are decimal strings, e.g. "49.99".
 */

export interface PravaClientConfig {
  /** Secret key — `sk_test_*` (sandbox) or `sk_live_*` (production). Server-side only. */
  readonly secretKey: string;
  /** Override the base URL. Defaults from the key prefix (see `defaultBaseUrl`). */
  readonly baseUrl?: string;
  /** Injectable fetch for tests. Defaults to globalThis.fetch. */
  readonly fetch?: typeof globalThis.fetch;
  /** Request timeout in ms. Default 15000. */
  readonly timeoutMs?: number;
}

export interface MerchantDetails {
  readonly name: string;
  readonly url: string;
  readonly countryCodeIso2: string;
  readonly categoryCode?: string;
  readonly category?: string;
}

export interface ProductLine {
  readonly description: string;
  readonly unitPrice: string;
  readonly productId?: string;
  readonly quantity?: number;
}

export interface PurchaseContextEntry {
  readonly merchantDetails: MerchantDetails;
  readonly productDetails: readonly ProductLine[];
}

export interface MandateSetup {
  readonly recurringFrequency?: "one_time" | "weekly" | "monthly" | "yearly";
  readonly merchantScope?: "listed" | "any";
  readonly validUntil?: string;
  readonly maxCharges?: number;
}

export interface CreateSessionRequest {
  readonly userId: string;
  readonly userEmail: string;
  readonly totalAmount: string;
  readonly currency: string;
  readonly purchaseContext: readonly PurchaseContextEntry[];
  readonly integrationType?: "full_checkout" | "embedding";
  readonly callbackUrl?: string;
  readonly externalOrderRef?: string;
  readonly description?: string;
  readonly mandateSetup?: MandateSetup;
}

export interface CreateSessionResponse {
  readonly sessionId: string;
  readonly sessionToken: string;
  readonly iframeUrl: string;
  readonly orderId: string;
  readonly expiresAt: string;
  readonly authorizeOnly?: boolean;
}

/** Wire shape of Create Session — Prava returns snake_case here (except `authorizeOnly`). */
export interface WireCreateSessionResponse {
  readonly session_id: string;
  readonly session_token: string;
  readonly iframe_url: string;
  readonly order_id: string;
  readonly expires_at: string;
  readonly authorizeOnly?: boolean;
}

// ── wire (snake_case) request shapes ─────────────────────────────────────────
// Prava's API validates snake_case request bodies (confirmed live: camelCase
// fields fail with VAL_2001). The public client API stays camelCase and
// serializes to these shapes at the boundary.

export interface WireMerchantDetails {
  readonly name: string;
  readonly url: string;
  readonly country_code_iso2: string;
  readonly category_code?: string;
  readonly category?: string;
}

export interface WireProductLine {
  readonly description: string;
  readonly unit_price: string;
  readonly product_id?: string;
  readonly quantity?: number;
}

export interface WirePurchaseContextEntry {
  readonly merchant_details: WireMerchantDetails;
  readonly product_details: readonly WireProductLine[];
}

export interface WireMandateSetup {
  readonly recurring_frequency?: "one_time" | "weekly" | "monthly" | "yearly";
  readonly merchant_scope?: "listed" | "any";
  readonly valid_until?: string;
  readonly max_charges?: number;
}

export interface WireCreateSessionRequest {
  readonly user_id: string;
  readonly user_email: string;
  readonly total_amount: string;
  readonly currency: string;
  readonly purchase_context: readonly WirePurchaseContextEntry[];
  readonly integration_type?: "full_checkout" | "embedding";
  readonly callback_url?: string;
  readonly external_order_ref?: string;
  readonly description?: string;
  readonly mandate_setup?: WireMandateSetup;
}

export interface WireChargeMandateRequest {
  readonly amount: string;
  readonly reference?: string;
  readonly purchase_context?: readonly WirePurchaseContextEntry[];
}

export interface WireReportChargeRequest {
  readonly txn_status: "APPROVED" | "DECLINED";
  readonly txn_type: "PURCHASE";
  readonly authorization_code?: string;
  readonly response_code?: string;
  readonly amount_paid?: string;
}

export interface CardCredentials {
  readonly token: string;
  readonly dynamicCvv: string;
  readonly expiryMonth: string;
  readonly expiryYear: string;
}

export interface ChargeMandateRequest {
  /** Decimal string with up to 2 decimals, e.g. "40.00". */
  readonly amount: string;
  /** Idempotency key — same mandateId + reference returns the original charge. */
  readonly reference?: string;
  readonly purchaseContext?: readonly PurchaseContextEntry[];
}

export interface ChargeMandateResponse {
  readonly mandateId: string;
  readonly instructionId: string;
  readonly transactionId: string;
  readonly orderId: string;
  readonly status: "awaiting_result" | "failed";
  readonly fetchStatus: "SUCCESS" | "FAILURE";
  /** Merchant callers (secret key) receive plaintext credentials. */
  readonly credentials?: CardCredentials;
  /** Agent callers receive an encrypted payload instead. */
  readonly encryptedPayload?: {
    readonly ephemeral_public_key: string;
    readonly iv: string;
    readonly auth_tag: string;
    readonly data: string;
  };
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly deduplicated?: boolean;
}

export interface MandateSummary {
  readonly id: string;
  readonly status: "pending" | "active" | "paused" | "consumed" | "cancelled" | "expired";
  readonly state: "available" | "consumed" | "expired";
  readonly recurringFrequency: "one_time" | "weekly" | "monthly" | "yearly";
  readonly merchantScope: "any" | "listed";
  readonly merchantName: string;
  readonly approvedAmount: string;
  readonly remaining: string;
  readonly currency: string;
  readonly validUntil: string | null;
  readonly renewsAt: string | null;
  readonly lastCharge: { readonly status: string; readonly at: string } | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MandateChargeRecord {
  readonly transactionId: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: string;
  readonly reference: string | null;
  readonly createdAt: string;
}

export interface MandateDetail extends MandateSummary {
  readonly spent: string;
  readonly chargeCount: number;
  readonly charges: readonly MandateChargeRecord[];
}

export interface ReportChargeRequest {
  readonly txnStatus: "APPROVED" | "DECLINED";
  readonly txnType: "PURCHASE";
  readonly authorizationCode?: string;
  readonly responseCode?: string;
  readonly amountPaid?: string;
}

export interface ReportChargeResponse {
  readonly mandateId: string;
  readonly transactionId: string;
  readonly orderId: string;
  readonly status: "completed" | "failed";
  readonly mandateStatus: string;
  readonly visaConfirmation: "SUCCESS" | "FAILURE";
}

export interface SessionPaymentResult {
  readonly sessionId: string;
  readonly orderId: string | null;
  readonly status: "pending" | "awaiting_result" | "completed" | "failed";
  readonly transactions: readonly {
    readonly txnId: string;
    readonly status: string;
    readonly lineItems: readonly {
      readonly txnRefId: string;
      readonly merchantName: string | null;
      readonly merchantUrl: string | null;
      readonly totalAmount: string;
      readonly status: string;
      readonly token: string | null;
      readonly dynamicCvv: string | null;
      readonly expiryMonth: string | null;
      readonly expiryYear: string | null;
      readonly products: readonly unknown[];
    }[];
    readonly error?: { readonly code: string; readonly message: string };
  }[];
}

/** Wire shape of Get Payment Result — snake_case on the wire. */
export interface WireSessionPaymentResult {
  readonly session_id: string;
  readonly order_id: string | null;
  readonly status: "pending" | "awaiting_result" | "completed" | "failed";
  readonly transactions: readonly {
    readonly txn_id: string;
    readonly status: string;
    readonly line_items: readonly {
      readonly txn_ref_id: string;
      readonly merchant_name: string | null;
      readonly merchant_url: string | null;
      readonly total_amount: string;
      readonly status: string;
      readonly token: string | null;
      readonly dynamic_cvv: string | null;
      readonly expiry_month: string | null;
      readonly expiry_year: string | null;
      readonly products: readonly unknown[];
    }[];
    readonly error?: { readonly code: string; readonly message: string };
  }[];
}

/** A minted card credential with the transaction metadata needed to report the outcome. */
export interface PravaPaymentResult {
  readonly mandateId: string;
  readonly transactionId: string;
  readonly orderId: string;
  /** The idempotency reference the charge was minted under (the intent hash). */
  readonly reference: string;
  readonly amount: string;
  readonly currency: "USD";
  readonly credentials: CardCredentials;
  readonly deduplicated: boolean;
}
