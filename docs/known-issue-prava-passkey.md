# Known issue: Prava sandbox passkey creation fails (blocks the mandate approval)

Status: reproduced again in both Brave and **real Chrome** — not a browser issue.

Session used for the Chrome attempt: `ses_01KYYPA7J5PE7NRY95FN98BMYR`.
Error shown: "Authentication Failed - Authentication couldn't be completed.
Please try again."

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

**The unusual part:** the browser never shows ANY prompt — not the Touch ID
dialog, not a "security key / phone" picker. Zero prompt means the failure is
happening before the WebAuthn call reaches native UI. Since Chrome fails the
same way, this now points at the machine itself: **no usable platform
authenticator and no fallback picker offered** (iCloud Keychain passkeys not
enabled / no Touch ID enrollment on this Mac), which makes the WebAuthn
`create()` call fail with a generic "Authentication Failed" instead of
presenting authenticator options.

## Session errors captured in the Prava sandbox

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

1. **Verify the machine can create ANY passkey**: open https://www.passkeys.io
   in Chrome and Register. If that fails too, it is 100% a machine-level
   authenticator problem, not Prava.
2. **Enable iCloud Keychain passkeys on the Mac** — System Settings →
   Apple Account → iCloud → Passwords & Keychain → "Sync this Mac", and
   System Settings → Passwords → enable passkeys. This gives Chrome/Safari a
   working platform authenticator and is the most likely fix on this machine.
3. **Use a physical security key** (YubiKey / FIDO2) — the docs explicitly
   support security keys, which need no platform authenticator at all.
4. **Try a phone-based cross-device passkey** (QR via Bluetooth) — but note no
   picker appeared so far, so this may not be reachable until step 2 works.
5. **If the machine still cannot create a passkey at passkeys.io after
   enabling Keychain**: report to Prava with all three session IDs
   (`ses_01KYYPA7J5PE7NRY95FN98BMYR`, `ses_01KYYJ9YQM8DKTCZ1BVGW3515D`,
   `ses_01KYYJG0QHTKPW9KA61MQK91PE`) and the exact
   `FIDO_START_FAILED: "Visa session initialization timeout"` text — a
   traceable report they can look up, rather than "passkey doesn't work".

## Why this is a demo blocker

Without an `active` mandate, `payForIntent` fails closed with
`MANDATE_NOT_FOUND` (by design — we never fabricate a purchase).
Everything else in the pipeline is proven live; the mandate approval is the
one remaining step between "policy APPROVED" and "single-use card minted +
receipt written".
