/**
 * @pravvar/policy-store — durable Supabase (Postgres) persistence for the Pravvar flow.
 *
 *  - `PolicyStore`: policies, proposals, and receipts CRUD (server-side, service-role key).
 *  - `SupabaseLedger`: the policy-engine `Ledger` contract backed by the `commitments` table; the
 *    engine's ledger window (budget, duplicate/cooldown clocks, replay nonces, rate) is a pure
 *    projection of the immutable approved-purchase rows.
 *  - `ledgerWindowFromCommitments`: the pure projection, fully unit-tested without a database.
 */
export {
  PolicyStore,
  createPolicyStoreFromEnv,
  createSupabaseLedgerFromEnv,
  type PolicyStoreConfig,
  type PolicyRecord,
  type MandateRecord,
  type NewMandateRecord,
} from "./client";
export {
  SupabaseLedger,
  ledgerWindowFromCommitments,
  emptyLedgerWindow,
  fetchWindowMs,
  PERIOD_MS,
  PolicyStoreError,
} from "./ledger";
export { commitmentRowFromDecision, type CommitmentRow } from "./rows";
