# @pravvar/prava-client

Typed server-side client for the [Prava](https://docs.prava.space) API, optimized for the
agent-initiated **mandate flow**: the owner approves a merchant-scoped mandate once via a passkey
iframe, then the agent mints a fresh single-use card per purchase without further passkey prompts.

## What it does

- **`createSession`** — open a checkout session, or a mandate-setup session when the
  `mandateSetup` block is present (authorize-only; returns `iframe_url` to embed for the owner).
- **`payForIntent`** — the high-level entry point for an agent. Resolves the active mandate for a
  customer, charges it with an idempotent `reference` derived from the intent hash, and returns
  the minted card credentials plus a receipt. Fails closed (`MANDATE_NOT_FOUND`,
  `MANDATE_AMBIGUOUS`, `NO_CREDENTIALS`) before any card is produced.
- **`chargeMandate` / `reportMandateCharge`** — mint credentials and report the merchant-side
  outcome (APPROVED/DECLINED) to settle the visa confirmation.
- **`getPaymentResult`** — poll a session; credentials appear only when the status is
  `awaiting_result`.
- **`listMandates` / `getMandate` / `revokeSession`** — inspection and cleanup.

## Setup

1. Create a Prava sandbox account and copy your `sk_test_*` secret key.
2. Set it as `PRAVA_SECRET_KEY` (server-side only). Keys starting with `sk_live_` route to the
   production API; anything else uses the sandbox.

```ts
import { PravaClient } from "@pravvar/prava-client";

const prava = new PravaClient({ secretKey: process.env.PRAVA_SECRET_KEY! });
const result = await prava.payForIntent({
  intent,                                  // a @pravvar/shared-types PurchaseIntent
  customerId: "cust_42",
  mandateId: "mdt_7",                      // optional; otherwise resolved from listMandates
  maxAmountCents: 40000n,                  // hard ceiling, enforced before any Prava call
});
// result.credentials.token + dynamicCvv — one-time use
```

## Security notes

- Server-side only: the secret key signs every request, so this client must never be bundled into
  a browser.
- Each charge is single-use and scoped to the merchant in the mandate; `reference` makes charges
  idempotent per intent (`deduplicated: true` on replay).
- On `402`/`409`, the client throws a `PravaApiError` with the API's structured `code`, `status`,
  and `details`; local failures (timeout, ceiling, mandate resolution) throw a `PravaClientError`.

## Testing

Unit tests run against a scripted fetch stub — no live keys or network required:

```sh
pnpm test:prava
```
