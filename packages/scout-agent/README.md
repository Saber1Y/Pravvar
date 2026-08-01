# @pravvar/scout-agent

The Pravvar agent: discovers real products, ranks them, asks the deterministic policy engine for
permission, then pays with a single-use Prava card and writes an auditable receipt. One run, end to
end — no mocked data.

## Pipeline

`ScoutAgent.run(request, { customerId, mandateId?, policyId? })` executes, in order:

1. **Resolve a policy** — the first ACTIVE policy (or the one given by `policyId`). Fail-closed:
   no policy → `ScoutError`, and no proposal is ever written.
2. **Discover** (`ShoppingDiscovery`) — real Google Shopping results via the SerpAPI free tier
   (`engine=google_shopping`). Filters out results without a parseable price, title, or link.
3. **Rank** (`GroqRanker`) — llama-3.3-70b-versatile on the Groq free tier scores every product
   against the buyer's request and returns a strict JSON ranking. Parse/validation failures abort
   the run rather than inventing a pick.
4. **Build the purchase intent** (`buildPurchaseIntent`) — hashes the task, product, and policy,
   adds a random 128-bit nonce and a deadline, and converts the price to integer cents.
5. **Policy decision** — `evaluateIntentSerialized` runs the 14-rule engine. The decision is
   recorded on the proposal:
   - `APPROVED` → continue to payment.
   - anything else (ALLOWED but not approved, ESCALATED, BLOCKED) → the run returns the decision
     with `payment`/`receipt` null. No money moves.
6. **Pay** (`payForIntent`) — mints a single-use card against the customer's active Prava mandate
   (or the explicit `mandateId`), idempotent per intent hash.
7. **Report** — `reportMandateCharge` settles the checkout outcome with the card network.
8. **Receipt** — `createReceipt` persists the full trace: request, products, decision, payment
   metadata, and Prava status.

All state goes through a `PolicyStoreLike` interface (`listPolicies`, `createProposal`,
`updateProposal`, `createReceipt`), so tests use an in-memory fake while production uses the
Supabase-backed `PolicyStore`.

## Wiring

`createScoutAgentFromEnv()` builds everything from these environment variables and validates them:

| Variable | Used for |
| --- | --- |
| `SERPAPI_KEY` | Google Shopping discovery |
| `GROQ_API_KEY` | product ranking (free tier) |
| `PRAVA_SECRET_KEY` | card minting + settlement |
| `SUPABASE_URL` | policy/proposal/receipt storage |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role DB access |

```ts
import { createScoutAgentFromEnv } from "@pravvar/scout-agent";

const result = await createScoutAgentFromEnv().run("a 4K monitor under $400", {
  customerId: "cust_42",
});
if (result.decision.decision === "APPROVED") {
  // result.payment.credentials.token + dynamicCvv — one-time use
}
```

## Live-verified wire shapes

The request bodies are written against the real sandbox APIs, not guesses:

- SerpAPI returns `product_link` (not `link`) and may return numeric `reviews` — normalized here.
- Groq `json_object` mode requires the word "json" in the prompt — satisfied by the system prompt.
- Prava validates snake_case request bodies (`total_amount`, `purchase_context`, `txn_status` …);
  `@pravvar/prava-client` serializes to that shape.

## Testing

`test/scout.test.ts` runs the full pipeline against scripted stubs shaped like the real responses
(including the `report` route matched before `charge` so `/charges/{id}/report` isn't swallowed):

```sh
pnpm test:scout
```
