import type { PurchaseIntent } from "@pravvar/shared-types";
import { PravaApiError, PravaClientError } from "./errors";
import type {
  CardCredentials,
  ChargeMandateRequest,
  ChargeMandateResponse,
  CreateSessionRequest,
  CreateSessionResponse,
  MandateDetail,
  MandateSummary,
  MerchantDetails,
  PravaClientConfig,
  PravaPaymentResult,
  ProductLine,
  PurchaseContextEntry,
  ReportChargeRequest,
  ReportChargeResponse,
  SessionPaymentResult,
  WireChargeMandateRequest,
  WireCreateSessionRequest,
  WireCreateSessionResponse,
  WirePurchaseContextEntry,
  WireReportChargeRequest,
  WireSessionPaymentResult,
} from "./types";

/**
 * Prava client for the Pravvar checkout step. Server-side only — it authenticates with the secret
 * key, which must never reach a client bundle.
 *
 * The core flow (`payForIntent`): a human approves a merchant-scoped mandate once via the Prava
 * iframe (passkey), then the agent charges against it per purchase — Prava mints a single-use card
 * credential, no passkey needed per charge. The policy engine gates the charge before this runs.
 */

const DEFAULT_TIMEOUT_MS = 15_000;

/** Base URL from the key prefix: sandbox keys hit the sandbox API, live keys the production API. */
export function defaultBaseUrl(secretKey: string): string {
  return secretKey.startsWith("sk_live_") ? "https://api.prava.space" : "https://sandbox.api.prava.space";
}

/** `40000n` (cents) → `"400.00"`. Exact string math, no float drift. */
export function centsToDecimal(cents: bigint): string {
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = abs % 100n;
  return `${sign}${whole.toString()}.${frac.toString().padStart(2, "0")}`;
}

/** Display amount → decimal string ("379" → "379.00"). Rejects >2 decimals rather than silently rounding. */
export function moneyDisplay(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new PravaClientError("AMOUNT_INVALID", `amount must be a finite non-negative number, got ${String(amount)}`);
  }
  const cents = Math.round(amount * 100);
  if (Math.abs(amount * 100 - cents) > 1e-6) {
    throw new PravaClientError("AMOUNT_TOO_PRECISE", `amount ${amount} has more than 2 decimal places`);
  }
  return (cents / 100).toFixed(2);
}

export class PravaClient {
  private readonly secretKey: string;
  private readonly baseUrl: string;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(config: PravaClientConfig) {
    if (!config.secretKey || !config.secretKey.startsWith("sk_")) {
      throw new PravaClientError("INVALID_KEY", "PravaClient requires a secret key (sk_test_* / sk_live_*)");
    }
    this.secretKey = config.secretKey;
    this.baseUrl = (config.baseUrl ?? defaultBaseUrl(config.secretKey)).replace(/\/+$/, "");
    this.fetcher = config.fetch ?? globalThis.fetch;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Low-level request wrapper: auth header, JSON body, structured error parsing, timeout. */
  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      const init: RequestInit = {
        method,
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      };
      if (body !== undefined) init.body = JSON.stringify(body);
      res = await this.fetcher(`${this.baseUrl}${path}`, init);
    } catch (err) {
      throw new PravaClientError("NETWORK_ERROR", `Prava request to ${path} failed`, err);
    }

    const text = await res.text();
    if (!res.ok) {
      throw parseError(text, res.status, path);
    }
    if (text.length === 0) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new PravaApiError("BAD_RESPONSE", `Prava returned non-JSON on ${path}`, res.status);
    }
  }

  // ── sessions ────────────────────────────────────────────────────────────────

  /** Create a payment session — standard checkout, or mandate setup when `mandateSetup` is set. */
  async createSession(req: CreateSessionRequest): Promise<CreateSessionResponse> {
    const wire = await this.request<WireCreateSessionResponse>("POST", "/v1/sessions", toWireCreateSessionRequest(req));
    return toCreateSessionResponse(wire);
  }

  /** Poll a session for its status and, when ready, the minted credentials. */
  async getPaymentResult(sessionId: string): Promise<SessionPaymentResult> {
    const wire = await this.request<WireSessionPaymentResult>(
      "GET",
      `/v1/sessions/${encodeURIComponent(sessionId)}/payment-result`,
    );
    return toSessionPaymentResult(wire);
  }

  /** Revoke a session before it is used. */
  async revokeSession(sessionId: string): Promise<unknown> {
    return this.request("POST", `/v1/sessions/${encodeURIComponent(sessionId)}/revoke`);
  }

  // ── mandates ─────────────────────────────────────────────────────────────────

  async listMandates(customerId?: string, standingOnly = true): Promise<readonly MandateSummary[]> {
    const params = new URLSearchParams();
    if (customerId) params.set("customer_id", customerId);
    if (standingOnly) params.set("standing_only", "true");
    const qs = params.toString();
    const res = await this.request<{ readonly mandates: readonly MandateSummary[] }>(
      "GET",
      `/v1/mandates${qs ? `?${qs}` : ""}`,
    );
    return res.mandates ?? [];
  }

  async getMandate(mandateId: string): Promise<MandateDetail> {
    return this.request<MandateDetail>("GET", `/v1/mandates/${encodeURIComponent(mandateId)}`);
  }

  /** Mint single-use card credentials against an active mandate — no passkey. */
  async chargeMandate(mandateId: string, req: ChargeMandateRequest): Promise<ChargeMandateResponse> {
    return this.request<ChargeMandateResponse>("POST", `/v1/mandates/${encodeURIComponent(mandateId)}/charge`, toWireChargeMandateRequest(req));
  }

  /** Settle a charge outcome (APPROVED / DECLINED) with the card network. */
  async reportMandateCharge(
    mandateId: string,
    transactionId: string,
    req: ReportChargeRequest,
  ): Promise<ReportChargeResponse> {
    return this.request<ReportChargeResponse>(
      "POST",
      `/v1/mandates/${encodeURIComponent(mandateId)}/charges/${encodeURIComponent(transactionId)}/report`,
      toWireReportChargeRequest(req),
    );
  }

  // ── high-level: pay for an approved intent ───────────────────────────────────

  /**
   * The RouteDock-`pay()`-style entry point: charge the policy-approved purchase. Resolves the
   * active merchant-scoped mandate for the customer (or uses `opts.mandateId`), mints the card
   * credential keyed idempotently by the intent hash, and returns it with the transaction metadata
   * needed to report the checkout outcome.
   *
   * Throws `PravaClientError` on local validation failures and `PravaApiError` on Prava rejections
   * (e.g. `MANDATE_NOT_ACTIVE`, `THRESHOLD_EXCEEDED`). A failed mint (no credentials) throws
   * `PravaApiError` carrying the charge's `errorCode`/`errorMessage`.
   */
  async payForIntent(
    intent: PurchaseIntent,
    opts: {
      readonly customerId: string;
      /** Merchant as the card network sees it. Defaults come from the intent's product. */
      readonly merchant?: Partial<MerchantDetails>;
      /** Explicit mandate id — preferred. Otherwise resolved from the customer's active mandates. */
      readonly mandateId?: string;
      /** Idempotency key. Defaults to the intent hash. */
      readonly reference?: string;
    },
  ): Promise<PravaPaymentResult> {
    if (intent.currency !== "USD") {
      throw new PravaClientError("CURRENCY_UNSUPPORTED", `Prava cards are USD, got ${intent.currency}`);
    }
    const amount = moneyDisplay(intent.amount);
    const amountCents = BigInt(Math.round(intent.amount * 100));
    if (amountCents > intent.maxAmountCents) {
      throw new PravaClientError(
        "AMOUNT_ABOVE_CEILING",
        `amount ${amount} exceeds the intent ceiling ${centsToDecimal(intent.maxAmountCents)}`,
      );
    }

    const mandateId = opts.mandateId ?? (await this.resolveMandateId(opts.customerId, opts.merchant?.name ?? intent.product.merchantName));
    const reference = opts.reference ?? intent.taskHash.toLowerCase();

    const product = intent.product;
    const merchant: MerchantDetails = {
      name: opts.merchant?.name ?? product.merchantName,
      url: opts.merchant?.url ?? product.productUrl,
      countryCodeIso2: opts.merchant?.countryCodeIso2 ?? "US",
      ...(opts.merchant?.categoryCode !== undefined ? { categoryCode: opts.merchant.categoryCode } : {}),
      ...(opts.merchant?.category !== undefined ? { category: opts.merchant.category } : {}),
    };

    const charge = await this.chargeMandate(mandateId, {
      amount,
      reference,
      purchaseContext: [
        {
          merchantDetails: merchant,
          productDetails: [
            {
              description: product.title,
              unitPrice: amount,
              productId: product.productHash.toLowerCase(),
              quantity: 1,
            },
          ],
        },
      ],
    });

    if (!charge.credentials) {
      throw new PravaApiError(
        charge.errorCode ?? "NO_CREDENTIALS",
        charge.errorMessage ?? "Prava did not mint credentials for the charge",
        200,
      );
    }

    return {
      mandateId: charge.mandateId,
      transactionId: charge.transactionId,
      orderId: charge.orderId,
      reference,
      amount,
      currency: "USD",
      credentials: charge.credentials as CardCredentials,
      deduplicated: charge.deduplicated ?? false,
    };
  }

  /**
   * Resolve the id of the customer's active mandate for a merchant. Fail-safe: exactly one active
   * mandate whose scope covers the merchant must match, otherwise it throws (never guess).
   */
  private async resolveMandateId(customerId: string, merchantName?: string): Promise<string> {
    const mandates = await this.listMandates(customerId, true);
    const matches = mandates.filter(
      (m) => m.status === "active" && (m.merchantScope === "any" || (merchantName !== undefined && m.merchantName === merchantName)),
    );
    if (matches.length === 0) {
      throw new PravaClientError(
        "MANDATE_NOT_FOUND",
        `no active Prava mandate for customer ${customerId}${merchantName ? ` at ${merchantName}` : ""} — approve one in the Prava iframe first`,
      );
    }
    if (matches.length > 1) {
      throw new PravaClientError(
        "MANDATE_AMBIGUOUS",
        `${matches.length} active mandates could cover this merchant — pass opts.mandateId explicitly`,
      );
    }
    return (matches[0] as MandateSummary).id;
  }
}

function parseError(text: string, status: number, path: string): PravaApiError {
  try {
    const body = JSON.parse(text) as { error?: { code?: string; message?: string; details?: unknown } };
    const code = body.error?.code ?? "HTTP_ERROR";
    const message = body.error?.message ?? `Prava request to ${path} failed with status ${status}`;
    return new PravaApiError(code, message, status, body.error?.details);
  } catch {
    return new PravaApiError("HTTP_ERROR", `Prava request to ${path} failed with status ${status}`, status);
  }
}

function toCreateSessionResponse(w: WireCreateSessionResponse): CreateSessionResponse {
  return {
    sessionId: w.session_id,
    sessionToken: w.session_token,
    iframeUrl: w.iframe_url,
    orderId: w.order_id,
    expiresAt: w.expires_at,
    ...(w.authorizeOnly !== undefined ? { authorizeOnly: w.authorizeOnly } : {}),
  };
}

function toSessionPaymentResult(w: WireSessionPaymentResult): SessionPaymentResult {
  return {
    sessionId: w.session_id,
    orderId: w.order_id,
    status: w.status,
    transactions: w.transactions.map((t) => ({
      txnId: t.txn_id,
      status: t.status,
      lineItems: t.line_items.map((li) => ({
        txnRefId: li.txn_ref_id,
        merchantName: li.merchant_name,
        merchantUrl: li.merchant_url,
        totalAmount: li.total_amount,
        status: li.status,
        token: li.token,
        dynamicCvv: li.dynamic_cvv,
        expiryMonth: li.expiry_month,
        expiryYear: li.expiry_year,
        products: li.products,
      })),
      ...(t.error ? { error: t.error } : {}),
    })),
  };
}

function toWirePurchaseContext(entries: readonly PurchaseContextEntry[]): readonly WirePurchaseContextEntry[] {
  return entries.map((entry) => ({
    merchant_details: {
      name: entry.merchantDetails.name,
      url: entry.merchantDetails.url,
      country_code_iso2: entry.merchantDetails.countryCodeIso2,
      ...(entry.merchantDetails.categoryCode !== undefined ? { category_code: entry.merchantDetails.categoryCode } : {}),
      ...(entry.merchantDetails.category !== undefined ? { category: entry.merchantDetails.category } : {}),
    },
    product_details: entry.productDetails.map((p: ProductLine) => ({
      description: p.description,
      unit_price: p.unitPrice,
      ...(p.productId !== undefined ? { product_id: p.productId } : {}),
      ...(p.quantity !== undefined ? { quantity: p.quantity } : {}),
    })),
  }));
}

function toWireCreateSessionRequest(req: CreateSessionRequest): WireCreateSessionRequest {
  return {
    user_id: req.userId,
    user_email: req.userEmail,
    total_amount: req.totalAmount,
    currency: req.currency,
    purchase_context: toWirePurchaseContext(req.purchaseContext),
    ...(req.integrationType !== undefined ? { integration_type: req.integrationType } : {}),
    ...(req.callbackUrl !== undefined ? { callback_url: req.callbackUrl } : {}),
    ...(req.externalOrderRef !== undefined ? { external_order_ref: req.externalOrderRef } : {}),
    ...(req.description !== undefined ? { description: req.description } : {}),
    ...(req.mandateSetup !== undefined
      ? {
          mandate_setup: {
            ...(req.mandateSetup.recurringFrequency !== undefined
              ? { recurring_frequency: req.mandateSetup.recurringFrequency }
              : {}),
            ...(req.mandateSetup.merchantScope !== undefined ? { merchant_scope: req.mandateSetup.merchantScope } : {}),
            ...(req.mandateSetup.validUntil !== undefined ? { valid_until: req.mandateSetup.validUntil } : {}),
            ...(req.mandateSetup.maxCharges !== undefined ? { max_charges: req.mandateSetup.maxCharges } : {}),
          },
        }
      : {}),
  };
}

function toWireChargeMandateRequest(req: ChargeMandateRequest): WireChargeMandateRequest {
  return {
    amount: req.amount,
    ...(req.reference !== undefined ? { reference: req.reference } : {}),
    ...(req.purchaseContext !== undefined ? { purchase_context: toWirePurchaseContext(req.purchaseContext) } : {}),
  };
}

function toWireReportChargeRequest(req: ReportChargeRequest): WireReportChargeRequest {
  return {
    txn_status: req.txnStatus,
    txn_type: req.txnType,
    ...(req.authorizationCode !== undefined ? { authorization_code: req.authorizationCode } : {}),
    ...(req.responseCode !== undefined ? { response_code: req.responseCode } : {}),
    ...(req.amountPaid !== undefined ? { amount_paid: req.amountPaid } : {}),
  };
}
