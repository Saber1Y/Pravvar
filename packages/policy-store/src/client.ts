import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Decision,
  Policy,
  PolicyStatus,
  PravaReceiptMeta,
  Proposal,
  ProposalStatus,
  PurchaseIntent,
  PurchaseReceipt,
  ScoredProduct,
} from "@pravvar/shared-types";
import { PolicyStoreError } from "./ledger";

/**
 * Supabase-backed persistence for policies, proposals, and receipts. Server-side only — it is built
 * on the service-role key (which bypasses RLS), so it must never be imported into a client bundle.
 */

export interface PolicyStoreConfig {
  readonly url: string;
  readonly serviceRoleKey: string;
}

/** A policy row: the engine's `Policy` plus the identity columns the schema stores alongside it. */
export interface PolicyRecord extends Policy {
  readonly agentId: string;
  readonly ownerId: string;
  readonly name: string;
}

export class PolicyStore {
  private readonly supabase: SupabaseClient;

  constructor(private readonly config: PolicyStoreConfig) {
    this.supabase = createClient(config.url, config.serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  // ── policies ──────────────────────────────────────────────────────────────────

  async getPolicy(policyId: string): Promise<Policy | null> {
    const { data, error } = await this.supabase
      .from("policies")
      .select("id, version, status, rules")
      .eq("id", policyId)
      .maybeSingle();
    if (error) throw new PolicyStoreError(`getPolicy failed: ${error.message}`);
    return data ? ({ id: data.id, version: data.version, status: data.status, rules: data.rules } as Policy) : null;
  }

  async listPolicies(): Promise<readonly PolicyRecord[]> {
    const { data, error } = await this.supabase
      .from("policies")
      .select("id, agent_id, owner_id, name, version, status, rules")
      .order("created_at", { ascending: false });
    if (error) throw new PolicyStoreError(`listPolicies failed: ${error.message}`);
    return ((data ?? []) as RawPolicyRow[]).map(toPolicyRecord);
  }

  async upsertPolicy(record: PolicyRecord): Promise<void> {
    const { error } = await this.supabase.from("policies").upsert(
      {
        id: record.id,
        agent_id: record.agentId,
        owner_id: record.ownerId,
        name: record.name,
        version: record.version,
        status: record.status,
        rules: record.rules,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    if (error) throw new PolicyStoreError(`upsertPolicy failed: ${error.message}`);
  }

  async setPolicyStatus(policyId: string, status: PolicyStatus): Promise<void> {
    const { error } = await this.supabase
      .from("policies")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", policyId);
    if (error) throw new PolicyStoreError(`setPolicyStatus failed: ${error.message}`);
  }

  // ── proposals ────────────────────────────────────────────────────────────────

  async getProposal(proposalId: string): Promise<Proposal | null> {
    const { data, error } = await this.supabase
      .from("proposals")
      .select("*")
      .eq("id", proposalId)
      .maybeSingle();
    if (error) throw new PolicyStoreError(`getProposal failed: ${error.message}`);
    return data ? (toProposal(data as RawProposalRow) as Proposal) : null;
  }

  async createProposal(proposal: Proposal): Promise<void> {
    const { error } = await this.supabase.from("proposals").insert(toProposalRow(proposal));
    if (error) throw new PolicyStoreError(`createProposal failed: ${error.message}`);
  }

  /** Append a decision (and optionally the selected intent) to an existing proposal. */
  async updateProposal(
    proposalId: string,
    patch: {
      readonly status?: ProposalStatus;
      readonly selected?: ScoredProduct;
      readonly intent?: PurchaseIntent;
      readonly decision?: Decision;
    },
  ): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.selected !== undefined) payload.selected = patch.selected;
    if (patch.intent !== undefined) payload.intent = patch.intent;
    if (patch.decision !== undefined) payload.decision = patch.decision;
    if (Object.keys(payload).length === 0) return;

    const { error } = await this.supabase.from("proposals").update(payload).eq("id", proposalId);
    if (error) throw new PolicyStoreError(`updateProposal failed: ${error.message}`);
  }

  async listProposals(agentId?: string): Promise<readonly Proposal[]> {
    let query = this.supabase.from("proposals").select("*").order("created_at", { ascending: false });
    if (agentId) query = query.eq("agent_id", agentId);
    const { data, error } = await query;
    if (error) throw new PolicyStoreError(`listProposals failed: ${error.message}`);
    return ((data ?? []) as RawProposalRow[]).map((r) => toProposal(r) as Proposal);
  }

  // ── receipts ──────────────────────────────────────────────────────────────────

  async createReceipt(receipt: PurchaseReceipt): Promise<void> {
    const { error } = await this.supabase.from("receipts").insert({
      receipt_id: receipt.receiptId,
      proposal_id: receipt.proposalId,
      intent_hash: receipt.intentHash,
      intent: receipt.intent,
      decision: receipt.decision,
      prava: receipt.prava ?? null,
    });
    if (error) throw new PolicyStoreError(`createReceipt failed: ${error.message}`);
  }

  async getReceipt(receiptId: string): Promise<PurchaseReceipt | null> {
    const { data, error } = await this.supabase
      .from("receipts")
      .select("*")
      .eq("receipt_id", receiptId)
      .maybeSingle();
    if (error) throw new PolicyStoreError(`getReceipt failed: ${error.message}`);
    if (!data) return null;
    const receipt: MutableReceipt = {
      receiptId: data.receipt_id,
      proposalId: data.proposal_id,
      intentHash: data.intent_hash as PurchaseReceipt["intentHash"],
      intent: data.intent as PurchaseIntent,
      decision: data.decision as Decision,
      createdAt: data.created_at,
    };
    if (data.prava) receipt.prava = data.prava as PravaReceiptMeta;
    return receipt;
  }

  async listReceipts(): Promise<readonly PurchaseReceipt[]> {
    const { data, error } = await this.supabase
      .from("receipts")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new PolicyStoreError(`listReceipts failed: ${error.message}`);
    return ((data ?? []) as RawReceiptRow[]).map((r) => {
      const receipt: MutableReceipt = {
        receiptId: r.receipt_id,
        proposalId: r.proposal_id,
        intentHash: r.intent_hash as PurchaseReceipt["intentHash"],
        intent: r.intent as PurchaseIntent,
        decision: r.decision as Decision,
        createdAt: r.created_at,
      };
      if (r.prava) receipt.prava = r.prava as PravaReceiptMeta;
      return receipt;
    });
  }
}

type MutableReceipt = {
  -readonly [K in keyof PurchaseReceipt]: PurchaseReceipt[K];
};

/** Build a server-side store from the standard env vars; throws if either is missing. */
export function createPolicyStoreFromEnv(): PolicyStore {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new PolicyStoreError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  return new PolicyStore({ url, serviceRoleKey });
}

// ── row mappers ────────────────────────────────────────────────────────────────

interface RawPolicyRow {
  readonly id: string;
  readonly agent_id: string;
  readonly owner_id: string;
  readonly name: string;
  readonly version: number;
  readonly status: PolicyStatus;
  readonly rules: Policy["rules"];
}

interface RawProposalRow {
  readonly id: string;
  readonly request: string;
  readonly agent_id: string;
  readonly products: readonly ScoredProduct[];
  readonly selected: ScoredProduct | null;
  readonly intent: PurchaseIntent | null;
  readonly decision: Decision | null;
  readonly status: ProposalStatus;
  readonly agent_reasoning: string | null;
  readonly created_at: string;
}

interface RawReceiptRow {
  readonly receipt_id: string;
  readonly proposal_id: string;
  readonly intent_hash: string;
  readonly intent: PurchaseIntent;
  readonly decision: Decision;
  readonly prava: PurchaseReceipt["prava"] | null;
  readonly created_at: string;
}

function toPolicyRecord(r: RawPolicyRow): PolicyRecord {
  return {
    id: r.id,
    agentId: r.agent_id,
    ownerId: r.owner_id,
    name: r.name,
    version: r.version,
    status: r.status,
    rules: r.rules,
  };
}

function toProposal(r: RawProposalRow): Proposal {
  return {
    id: r.id,
    request: r.request,
    products: r.products ?? [],
    ...(r.selected ? { selected: r.selected } : {}),
    ...(r.intent ? { intent: r.intent } : {}),
    ...(r.decision ? { decision: r.decision } : {}),
    status: r.status,
    ...(r.agent_reasoning ? { agentReasoning: r.agent_reasoning } : {}),
    createdAt: r.created_at,
  };
}

function toProposalRow(p: Proposal): Record<string, unknown> {
  return {
    id: p.id,
    request: p.request,
    agent_id: p.intent?.agentId ?? p.decision?.policyId ?? "",
    products: p.products,
    selected: p.selected ?? null,
    intent: p.intent ?? null,
    decision: p.decision ?? null,
    status: p.status,
    agent_reasoning: p.agentReasoning ?? null,
  };
}
