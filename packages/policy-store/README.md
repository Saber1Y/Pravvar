# @pravvar/policy-store

Durable Supabase (Postgres) persistence for the Pravvar flow. The policy engine is pure; this
package is what makes a purchase real.

## What it does

- **`PolicyStore`** — CRUD for policies, proposals, and receipts. Server-side only: it is built
  on the Supabase service-role key (which bypasses RLS), so it must never be imported into a
  client bundle.
- **`SupabaseLedger`** — implements the `@pravvar/policy-engine` `Ledger` contract for
  `evaluateIntentSerialized`. The engine's ledger window (budget spend, duplicate/cooldown clocks,
  replay nonces, rolling-hour rate) is a **pure projection of the `commitments` table** — one
  immutable row per APPROVED purchase, no counters that can drift.
- **`ledgerWindowFromCommitments`** — the pure projection, unit-tested without a database.

## Setup

1. Create a free Supabase project.
2. Run `migrations/001_init.sql` in the SQL editor. RLS is enabled on every table with no public
   policies: access is service-role-only.
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (server-side only).

## Flow

```ts
import { createPolicyStoreFromEnv } from "@pravvar/policy-store";
import { evaluateIntentSerialized } from "@pravvar/policy-engine";

const store = createPolicyStoreFromEnv();
const policy = await store.getPolicy("12");       // Policy | null
const ledger = new SupabaseLedger(/* client */);  // see src/ledger.ts

const decision = await evaluateIntentSerialized(intent, policy, ledger, {
  lock: new PerAgentLock(),
});
if (decision.decision === "APPROVED") {
  await store.createReceipt({ ... });
}
```

## Tables

| Table         | Purpose                                                            |
| ------------- | ------------------------------------------------------------------ |
| `policies`    | The active-policy records the engine reads.                        |
| `commitments` | One immutable row per APPROVED purchase — the ledger window source.|
| `proposals`   | The scout agent's candidates + the decision on them.               |
| `receipts`    | Audit record linking proposal, decision, and Prava session.        |

## Testing

- Unit tests cover the pure window projection (`test/ledger-window.test.ts`) — no database needed.
- The `SupabaseLedger.read`/`commitApproved` query paths need live credentials; they are not
  exercised in CI without `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`.
