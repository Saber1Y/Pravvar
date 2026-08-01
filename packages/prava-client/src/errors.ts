/** A Prava API rejection — a non-2xx response with a structured `{ error: { code, message } }` body. */
export class PravaApiError extends Error {
  constructor(
    /** The machine-readable code from Prava, e.g. "VAL_2001", "MANDATE_NOT_ACTIVE". */
    public readonly code: string,
    message: string,
    /** The HTTP status, e.g. 409. */
    public readonly status: number,
    /** Prava's `details` payload when present (e.g. per-field validation). */
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "PravaApiError";
  }
}

/** A client-side validation or resolution failure — no HTTP round-trip happened (or it was local). */
export class PravaClientError extends Error {
  constructor(
    /** Machine-readable local code, e.g. "AMOUNT_ABOVE_CEILING", "MANDATE_NOT_FOUND". */
    public readonly code: string,
    message: string,
    /** The underlying error, when present (e.g. a network failure). */
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PravaClientError";
  }
}
