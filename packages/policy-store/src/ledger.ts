import { parseLedgerPartitionKey, type Ledger } from "@pravvar/policy-engine";
import type {
  BudgetPeriod,
  Decision,
  LedgerWindowState,
  Policy,
  PurchaseIntent,
  RecentIntent,
} from "@pravvar/shared-types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Hex } from "viem";
import { commitmentRowFromDecision, type CommitmentRow } from "./rows";

/**
 * The ledger window is a PURE projection of the `commitments` table: every field the engine reads
 * (budget spent, duplicate TTL window, same-merchant cooldown clock, replay nonces, rolling-hour
 * rate) is derivable from the immutable approved-purchase rows. No counters, no state to drift.
 */

/** Trailing-window length per budget period, in milliseconds. */
export const PERIOD_MS: Record<BudgetPeriod, number> = {
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
};

const HOUR_MS = 3_600_000;

/**
 * How far back `read` must fetch commitments so every window field is complete: the longest of the
 * budget period, the duplicate TTL, and the rolling hour.
 */
export function fetchWindowMs(policy: Policy): number {
  const periodMs = PERIOD_MS[policy.rules.budget.period] ?? PERIOD_MS.week;
  const ttlMs = policy.rules.duplicates.ttlMin * 60_000;
  return Math.max(periodMs, ttlMs, HOUR_MS);
}

/** Empty window — used when there is no policy (nothing was ever committed) or no matching rows. */
export function emptyLedgerWindow(): LedgerWindowState {
  return {
    spentInPeriodByAgent: 0,
    recentIntents: [],
    lastPurchaseByMerchant: {},
    purchasesInLastHour: 0,
    usedNonces: [],
  };
}

/**
 * Assemble the engine's `LedgerWindowState` from the fetched commitment rows for one policy.
 * `nowMs` is injected for deterministic tests. Future-dated rows (clock skew) are ignored.
 */
export function ledgerWindowFromCommitments(
  rows: readonly CommitmentRow[],
  policy: Policy,
  nowMs: number,
): LedgerWindowState {
  const periodMs = PERIOD_MS[policy.rules.budget.period] ?? PERIOD_MS.week;
  const ttlMs = policy.rules.duplicates.ttlMin * 60_000;

  let spent = 0;
  let purchasesInLastHour = 0;
  const lastPurchaseByMerchant: Record<string, number> = {};
  const usedNonces: string[] = [];
  const recentIntents: RecentIntent[] = [];

  for (const row of rows) {
    const ts = Date.parse(row.committed_at);
    if (!Number.isFinite(ts)) continue;
    const ageMs = nowMs - ts;
    if (ageMs < 0) continue;

    if (ageMs <= periodMs) spent += row.intent.amount;
    if (ageMs <= HOUR_MS) purchasesInLastHour += 1;

    const prior = lastPurchaseByMerchant[row.merchant_domain];
    if (prior === undefined || ts > prior) lastPurchaseByMerchant[row.merchant_domain] = ts;

    usedNonces.push(String(row.intent.nonce));

    if (ageMs <= ttlMs) {
      recentIntents.push({
        proposalId: row.proposal_id,
        taskHash: row.task_hash as Hex,
        merchantDomain: row.merchant_domain,
        productHash: row.product_hash as Hex,
        createdAtMs: ts,
      });
    }
  }

  return {
    spentInPeriodByAgent: spent,
    recentIntents,
    lastPurchaseByMerchant,
    purchasesInLastHour,
    usedNonces,
  };
}

/** A store error — distinct from a rejected Supabase query so callers can fail closed. */
export class PolicyStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyStoreError";
  }
}

/**
 * The Supabase-backed `Ledger` for `evaluateIntentSerialized`. `read` fetches the policy's recent
 * commitments (window chosen from the policy) and projects them; `commitApproved` inserts the
 * immutable commitment row (idempotent by intent_hash).
 */
export class SupabaseLedger implements Ledger {
  constructor(private readonly supabase: SupabaseClient) {}

  async read(partitionKey: string, policy?: Policy | null): Promise<LedgerWindowState> {
    const policyId = parseLedgerPartitionKey(partitionKey);
    if (!policyId || !policy) return emptyLedgerWindow();

    const sinceIso = new Date(Date.now() - fetchWindowMs(policy)).toISOString();
    const { data, error } = await this.supabase
      .from("commitments")
      .select("*")
      .eq("policy_id", policyId)
      .gte("committed_at", sinceIso);

    if (error) {
      throw new PolicyStoreError(`ledger read failed: ${error.message}`);
    }
    return ledgerWindowFromCommitments((data ?? []) as readonly CommitmentRow[], policy, Date.now());
  }

  async commitApproved(
    partitionKey: string,
    intent: PurchaseIntent,
    decision: Decision,
  ): Promise<void> {
    const policyId = parseLedgerPartitionKey(partitionKey);
    if (!policyId) {
      throw new PolicyStoreError("commitApproved called with the no-active-policy partition");
    }
    const row = commitmentRowFromDecision(policyId, intent, decision);
    const { error } = await this.supabase
      .from("commitments")
      .upsert(row, { onConflict: "intent_hash", ignoreDuplicates: true });

    if (error) {
      throw new PolicyStoreError(`commitApproved failed: ${error.message}`);
    }
  }
}
