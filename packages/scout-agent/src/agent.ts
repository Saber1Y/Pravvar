import { randomUUID } from "node:crypto";
import { evaluateIntentSerialized, type Ledger } from "@pravvar/policy-engine";
import {
  createPolicyStoreFromEnv,
  createSupabaseLedgerFromEnv,
  type PolicyRecord,
} from "@pravvar/policy-store";
import { PravaClient } from "@pravvar/prava-client";
import type {
  Decision,
  DecisionOutcome,
  Policy,
  Proposal,
  ProposalStatus,
  PurchaseIntent,
  PurchaseReceipt,
  ScoredProduct,
} from "@pravvar/shared-types";
import { ScoutError } from "./errors";
import { ShoppingDiscovery } from "./discovery";
import { GroqRanker } from "./ranker";
import { buildPurchaseIntent } from "./intent";

/**
 * The Pravvar scout. One `run()` drives the whole loop with REAL integrations:
 *
 *   1. discover — SerpAPI Google Shopping for the request,
 *   2. rank     — Groq scores the real results and picks the best,
 *   3. propose  — write the `Proposal` (products + pick) to the policy store,
 *   4. evaluate — the deterministic policy engine (serialized, ledger-backed),
 *   5. mint     — if APPROVED, `payForIntent` mints a single-use Prava card against the mandate,
 *   6. settle   — report APPROVED to Prava and write the durable `Receipt`.
 *
 * Fail-closed everywhere: no active policy, no products, no mandate, or a non-APPROVED decision
 * all end the run with an explicit result — never a fabricated purchase.
 */

/** The slice of PolicyStore the scout needs — structural, so tests can stub it. */
export interface PolicyStoreLike {
  listPolicies(): Promise<readonly PolicyRecord[]>;
  createProposal(proposal: Proposal): Promise<void>;
  updateProposal(
    proposalId: string,
    patch: {
      readonly status?: ProposalStatus;
      readonly selected?: ScoredProduct;
      readonly intent?: PurchaseIntent;
      readonly decision?: Decision;
    },
  ): Promise<void>;
  createReceipt(receipt: PurchaseReceipt): Promise<void>;
}

export interface ScoutAgentConfig {
  readonly serpApiKey: string;
  readonly groqApiKey: string;
  readonly store: PolicyStoreLike;
  readonly ledger: Ledger;
  readonly prava: PravaClient;
  /** Shared fetcher — injected in tests to stub SerpAPI + Groq. Defaults to global fetch. */
  readonly fetcher?: typeof globalThis.fetch;
  readonly groqModel?: string;
}

export interface ScoutRunInput {
  /** The buyer's natural-language request, e.g. "a 4K monitor under $400 for photo editing". */
  readonly request: string;
  /** The owner/customer whose Prava mandate covers the merchant. */
  readonly customerId: string;
  /** Explicit mandate id (preferred) — otherwise resolved from the customer's active mandates. */
  readonly mandateId?: string;
  /** Pin the policy; otherwise the agent uses the first ACTIVE policy. */
  readonly policyId?: string;
  readonly orgId?: string;
  readonly agentId?: string;
  /** Price ceiling in cents the agent commits to (anti-inflation). Defaults to the discovered price. */
  readonly maxAmountCents?: bigint;
}

export interface ScoutRunResult {
  readonly proposal: Proposal;
  readonly decision: Decision | null;
  readonly payment: PravaPaymentResultLike | null;
  readonly receipt: PurchaseReceipt | null;
  /** Short human summary of how the run ended — drives the UI. */
  readonly summary: string;
}

/** The payment slice the scout surfaces. */
export interface PravaPaymentResultLike {
  readonly mandateId: string;
  readonly transactionId: string;
  readonly orderId: string;
  readonly reference: string;
  readonly amount: string;
  readonly currency: "USD";
  readonly credentials: { readonly token: string; readonly dynamicCvv: string };
  readonly deduplicated: boolean;
}

export class ScoutAgent {
  private readonly discovery: ShoppingDiscovery;
  private readonly ranker: GroqRanker;

  constructor(private readonly config: ScoutAgentConfig) {
    const fetcher = config.fetcher ?? globalThis.fetch;
    this.discovery = new ShoppingDiscovery(config.serpApiKey, fetcher);
    this.ranker = new GroqRanker(config.groqApiKey, config.groqModel, fetcher);
  }

  async run(input: ScoutRunInput): Promise<ScoutRunResult> {
    const request = input.request.trim();
    if (request.length === 0) throw new ScoutError("request is required");

    const policy = await this.resolvePolicy(input);
    if (!policy) {
      throw new ScoutError("no ACTIVE policy for this agent — create one in the Pravvar dashboard first");
    }

    const products = await this.discovery.search(request);
    const scored = await this.ranker.rank(request, products);
    const selected = scored[0];
    if (!selected) throw new ScoutError("the ranker produced no picks");

    const proposalId = `proposal_${randomUUID()}`;
    const proposal: Proposal = {
      id: proposalId,
      request,
      products: scored,
      selected,
      status: "PENDING",
      createdAt: new Date().toISOString(),
    };
    await this.config.store.createProposal(proposal);

    const intent = buildPurchaseIntent({
      request,
      orgId: input.orgId ?? `org_${policy.ownerId}`,
      agentId: input.agentId ?? policy.agentId,
      policy,
      selected,
      maxAmountCents: input.maxAmountCents ?? BigInt(Math.round(selected.price * 100)),
      proposalId,
    });

    const decision = await evaluateIntentSerialized(intent, policy, this.config.ledger);
    const initialStatus = decisionStatus(decision.decision);
    await this.config.store.updateProposal(proposalId, { decision, status: initialStatus });

    if (decision.decision !== "APPROVED") {
      return {
        proposal,
        decision,
        payment: null,
        receipt: null,
        summary: `Blocked by policy: ${decision.decision}. ${decision.reasons[0] ?? ""}`,
      };
    }

    await this.config.store.updateProposal(proposalId, { intent, status: "CARD_ISSUED" });

    try {
      const payment = await this.config.prava.payForIntent(intent, {
        customerId: input.customerId,
        ...(input.mandateId !== undefined ? { mandateId: input.mandateId } : {}),
      });

      const report = await this.config.prava.reportMandateCharge(
        payment.mandateId,
        payment.transactionId,
        { txnStatus: "APPROVED", txnType: "PURCHASE", amountPaid: payment.amount },
      );

      const receipt: PurchaseReceipt = {
        receiptId: `receipt_${randomUUID()}`,
        proposalId,
        intentHash: decision.intentHash,
        intent,
        decision,
        prava: {
          mandateId: payment.mandateId,
          transactionId: payment.transactionId,
          orderId: payment.orderId,
          status: report.status === "completed" ? "COMPLETED" : "FAILED",
          reportedOutcome: "APPROVED",
        },
        createdAt: new Date().toISOString(),
      };
      await this.config.store.createReceipt(receipt);
      await this.config.store.updateProposal(proposalId, { status: "COMPLETED" });

      return {
        proposal,
        decision,
        payment,
        receipt,
        summary: `Card minted (${payment.amount} USD) — visa confirmation ${report.visaConfirmation}.`,
      };
    } catch (err) {
      // Fail-closed: never fabricate a purchase. Leave the APPROVED decision and intent on the
      // proposal so reviewers can re-run the charge, but surface the exact reason payment stopped.
      const message = err instanceof Error ? err.message : String(err);
      await this.config.store.updateProposal(proposalId, { status: "FAILED" });
      return {
        proposal,
        decision,
        payment: null,
        receipt: null,
        summary: `Approved by policy but payment failed: ${message}`,
      };
    }
  }

  private async resolvePolicy(input: ScoutRunInput): Promise<PolicyRecord | null> {
    const policies = await this.config.store.listPolicies();
    if (input.policyId) {
      return policies.find((p) => p.id === input.policyId && p.status === "ACTIVE") ?? null;
    }
    return policies.find((p) => p.status === "ACTIVE") ?? null;
  }
}

function decisionStatus(outcome: DecisionOutcome): ProposalStatus {
  if (outcome === "APPROVED") return "ALLOWED";
  if (outcome.startsWith("ESCALATED_")) return "ESCALATED";
  return "BLOCKED";
}

/** Build a scout wired from the standard env vars; throws listing what is missing. */
export function createScoutAgentFromEnv(fetcher?: typeof globalThis.fetch): ScoutAgent {
  const serpApiKey = process.env.SERPAPI_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;
  const secretKey = process.env.PRAVA_SECRET_KEY;
  const missing: string[] = [];
  if (!serpApiKey) missing.push("SERPAPI_KEY");
  if (!groqApiKey) missing.push("GROQ_API_KEY");
  if (!secretKey) missing.push("PRAVA_SECRET_KEY");
  if (!process.env.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (missing.length > 0) throw new ScoutError(`missing env: ${missing.join(", ")}`);

  const store = createPolicyStoreFromEnv();
  const ledger = createSupabaseLedgerFromEnv();
  const prava = new PravaClient({
    secretKey: secretKey as string,
    ...(fetcher !== undefined ? { fetch: fetcher } : {}),
  });
  return new ScoutAgent({
    serpApiKey: serpApiKey as string,
    groqApiKey: groqApiKey as string,
    store,
    ledger,
    prava,
    ...(fetcher !== undefined ? { fetcher } : {}),
  });
}
