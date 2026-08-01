/**
 * @pravvar/prava-client — server-side Prava client for the Pravvar checkout step.
 *
 * Mandate flow: the owner approves a merchant-scoped mandate once via the Prava iframe (passkey),
 * then `payForIntent` charges against it per purchase — Prava mints a single-use card credential
 * with no per-charge passkey. Amounts are decimal strings; credentials are minted server-side with
 * the secret key (merchant-caller plaintext credentials).
 */
export { PravaClient, defaultBaseUrl, centsToDecimal, moneyDisplay } from "./client";
export { PravaApiError, PravaClientError } from "./errors";
export type {
  PravaClientConfig,
  CardCredentials,
  CreateSessionRequest,
  CreateSessionResponse,
  ChargeMandateRequest,
  ChargeMandateResponse,
  MandateSummary,
  MandateDetail,
  MandateChargeRecord,
  ReportChargeRequest,
  ReportChargeResponse,
  SessionPaymentResult,
  PravaPaymentResult,
  MerchantDetails,
  ProductLine,
  PurchaseContextEntry,
  MandateSetup,
} from "./types";
