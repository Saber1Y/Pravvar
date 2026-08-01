# Known issue: Prava sandbox passkey creation fails (blocks the mandate approval)

Status: isolated to the Visa FIDO / WebAuthn enrollment step — card entry, OTP,
and pre-selection all pass; only passkey enrollment fails. Effectively
server-side; awaiting Prava support for the "cards shared via email" data and
confirmation that the sandbox Visa FIDO path is healthy.

Latest attempt (card path fully isolated):
- Session `ses_01KYYQP1CEDRT5PZW5EVQP02XB` created with
  `card.card_id = card_01KYYJ9EBJW4MHYSWAQXWBPNXD` (the enrolled 7789 test
  card), `mandate_setup` any-merchant, `integration_type: full_checkout`.
- Card verification passed: test OTP `456789` accepted.
- Passkey enrollment still fails: "Authentication Failed - Authentication
  couldn't be completed."

Earlier session used for the Chrome attempt: `ses_01KYYPA7J5PE7NRY95FN98BMYR`.

## What we are trying to do

Pravvar's agent charges purchases through a Prava one-time card.
The owner approves once up front: a "mandate" (`POST /v1/mandates`), created
via the Prava-hosted checkout page (`integration_type: "full_checkout"`).
That approval is the only human step in the whole flow. After it succeeds,
the agent can mint single-use cards automatically with `POST /v1/mandates/{id}/charge`.

## What works (verified live)

- The app runs; `/agent` scout page and `/api/agent/run` work.
- Card enrollment on the Prava page succeeds: test card
  `4622 9431 2313 7789` / CVV `757` / expiry `12/27` is saved as
  "VISA ···· 7789" on the `cust_saber` account.
- The full pipeline up to the charge step works live: SerpAPI discovery →
  Groq ranking → deterministic policy engine returns APPROVED →
  proposal persisted in Supabase.
- The charge step fails with a clean, expected error:
  `MANDATE_NOT_FOUND - no active Prava mandate for customer cust_saber ...`.
  So the only missing piece is the mandate approval itself.

## Confirmed from the Prava docs

- The sandbox uses **real WebAuthn prompts** (Touch ID, Face ID, or a
  **security key**). There is **no test-mode skip** — a mandate is only
  `active` once a passkey is enrolled.
- **Supported browsers: Chrome 80+, Safari 14+, Firefox 80+, Edge 80+.**
  Brave is **not** in that list. Brave's Shields/privacy protections are known
  to interfere with `navigator.credentials.create()` in some configurations —
  it can block the ceremony before the OS-level prompt ever appears.
- **Security keys are a supported authenticator**, and standard WebAuthn also
  offers a fallback picker ("use a security key" / "use a phone" QR-code
  cross-device passkey via Bluetooth) even on a machine with **zero** platform
  authenticator. A missing Touch ID should NOT produce a silent no-op.

## What fails

After the card is saved, the Prava page asks to create a payment passkey
(WebAuthn) for that card. This always fails:

- Brave: "Authentication Failed" / "We couldn't create a passkey at this time";
  the saved card shows "No Passkey" next to it.
- Safari (macOS): same result — passkey creation does not complete.
- **Chrome (real Chrome, not Brave), session `ses_01KYYPA7J5PE7NRY95FN98BMYR`:**
  "Authentication Failed - Authentication couldn't be completed. Please try
  again."

**This rules out Brave as the cause.** The browser is not the blocker.

## Key finding: the machine CAN create passkeys

https://www.passkeys.io **succeeded** on this Mac (in Chrome), enrolled via
**iCloud Keychain** ("You have successfully created a demo account",
passkey stored under iCloud Keychain). So:

- The machine has a **working platform authenticator** (iCloud Keychain).
- WebAuthn passkey creation works in the browser on this machine.
- **The failure is therefore specific to the Prava/Visa sandbox FIDO flow**,
  not the machine, browser, or missing Touch ID.

The "no usable authenticator" hypothesis is disproven. The realistic causes
left are: (a) the Prava/Visa page requests WebAuthn options that the local
authenticator does not satisfy (e.g. a required authenticator attachment,
algorithm, or attestation that iCloud Keychain does not provide), or (b) the
Visa-specific FIDO layer (`FIDO_START_FAILED: "Visa session initialization
timeout"`) is failing on the sandbox side before/beside the browser ceremony.

## Session errors captured in the Prava sandbox

- `ses_01KYYQP1CEDRT5PZW5EVQP02XB` — card pre-selected (`card_id`), OTP accepted,
  passkey enrollment still failed ("Authentication Failed")
- `ses_01KYYPA7J5PE7NRY95FN98BMYR` — Chrome attempt:
  "Authentication Failed - Authentication couldn't be completed."
- `ses_01KYYJ9YQM8DKTCZ1BVGW3515D` — `FIDO_START_FAILED`:
  "Visa session initialization timeout"
- `ses_01KYYJG0QHTKPW9KA61MQK91PE` — "Visa iframe failed to initialize
  after 2 retries" (this was the embedded-iframe variant, since removed)

Note: `FIDO_START_FAILED: "Visa session initialization timeout"` is a
**Visa-network-specific FIDO flow** (Visa Click-to-Pay / EMVCo authentication),
not a generic browser WebAuthn error. It could be a sandbox-side issue on
Visa's test network rather than purely a machine/authenticator problem.

## What we already ruled out / changed

- Embedded `<iframe>` hosting the Prava page cannot run WebAuthn
  (`FIDO_START_FAILED`), so we switched to a hosted new-tab approval
  (`integration_type: "full_checkout"`) and poll for completion. Not the cause.

## How to unblock — ordered, cheapest first

1. **Retry the Prava mandate once now** (fresh session). The machine's
   authenticator is confirmed working, so an earlier transient Visa-session
   failure could clear. Try Chrome, and if it still fails, one attempt each in
   **Safari and Firefox** (both in Prava's supported list) before concluding.
2. **If it still fails, report to Prava** — this is now a strong, traceable
   report: passkey creation works on this machine (passkeys.io via iCloud
   Keychain), but their Visa FIDO flow fails with
   `FIDO_START_FAILED: "Visa session initialization timeout"` and
   "Authentication Failed" across Chrome/Safari/Brave. Include all three
   session IDs (`ses_01KYYPA7J5PE7NRY95FN98BMYR`,
   `ses_01KYYJ9YQM8DKTCZ1BVGW3515D`, `ses_01KYYJG0QHTKPW9KA61MQK91PE`) and ask
   specifically about the Visa-side FIDO/EMVCo sandbox setup.
3. **Try a physical security key** (YubiKey / FIDO2) — supported by the docs;
   it changes the authenticator class entirely and bypasses whatever the local
   platform authenticator path is hitting.
4. **Try a phone-based cross-device passkey** (QR via Bluetooth) if a picker
   ever appears — not yet observed, so this is only reachable after one of the
   above opens the ceremony.

## Why this is a demo blocker

Without an `active` mandate, `payForIntent` fails closed with
`MANDATE_NOT_FOUND` (by design — we never fabricate a purchase).
Everything else in the pipeline is proven live; the mandate approval is the
one remaining step between "policy APPROVED" and "single-use card minted +
receipt written".
