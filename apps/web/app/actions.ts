"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import type { CreateSessionRequest, CreateSessionResponse, MandateSummary } from "@pravvar/prava-client";
import type { PolicyRules, PolicyStatus } from "@pravvar/shared-types";
import { getStore } from "@/lib/db";
import { getPrava } from "@/lib/prava";

export type ActionState = { ok: boolean; error?: string };

function serverError(err: unknown, fallback: string): ActionState {
  const message = err instanceof Error ? err.message : String(err);
  return { ok: false, error: `${fallback}: ${message}` };
}

// ── policies ───────────────────────────────────────────────────────────────────

export async function upsertPolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const store = getStore();
  if (!store) return { ok: false, error: "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured" };

  const name = String(formData.get("name") ?? "").trim();
  const agentId = String(formData.get("agentId") ?? "").trim();
  const ownerId = String(formData.get("ownerId") ?? "").trim();
  const status = String(formData.get("status") ?? "ACTIVE") as PolicyStatus;
  const rawRules = String(formData.get("rules") ?? "");
  if (!name || !agentId || !ownerId) return { ok: false, error: "name, agentId and ownerId are required" };

  let rules: PolicyRules;
  try {
    rules = JSON.parse(rawRules) as PolicyRules;
  } catch {
    return { ok: false, error: "rules must be valid JSON" };
  }
  for (const key of ["budget", "perCallCap", "escalateAbove", "categories", "merchants", "agents", "duplicates", "cooldowns", "rateLimit", "expiry"]) {
    if (!(key in rules)) return { ok: false, error: `rules is missing required field "${key}"` };
  }
  if (rules.budget.limit <= 0 || rules.perCallCap <= 0) {
    return { ok: false, error: "budget.limit and perCallCap must be positive" };
  }

  const id = randomUUID();
  try {
    await store.upsertPolicy({ id, agentId, ownerId, name, version: 1, status, rules });
  } catch (err) {
    return serverError(err, "failed to save policy");
  }
  revalidatePath("/policies");
  revalidatePath("/");
  return { ok: true };
}

export async function setPolicyStatusAction(policyId: string, status: PolicyStatus): Promise<void> {
  const store = getStore();
  if (!store) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured");
  try {
    await store.setPolicyStatus(policyId, status);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`failed to update policy status: ${message}`);
  }
  revalidatePath("/policies");
  revalidatePath("/");
}

// ── Prava mandate setup ────────────────────────────────────────────────────────

export interface MandateSetupResult extends ActionState {
  session?: CreateSessionResponse;
  customerId?: string;
  approvedAmount?: string;
}

/** Create an authorize-only mandate-setup session so the owner can approve the merchant once. */
export async function createMandateSessionAction(
  _prev: MandateSetupResult,
  formData: FormData,
): Promise<MandateSetupResult> {
  const prava = getPrava();
  if (!prava) return { ok: false, error: "PRAVA_SECRET_KEY not configured" };

  const customerId = String(formData.get("customerId") ?? "").trim();
  const customerEmail = String(formData.get("customerEmail") ?? "").trim();
  const merchantName = String(formData.get("merchantName") ?? "").trim();
  const merchantUrl = String(formData.get("merchantUrl") ?? "").trim();
  const merchantScope = String(formData.get("merchantScope") ?? "listed").trim() === "any" ? "any" : "listed";
  const approvedAmount = String(formData.get("approvedAmount") ?? "").trim();
  const currency = String(formData.get("currency") ?? "USD").trim() || "USD";
  if (!customerId || !customerEmail || !approvedAmount) {
    return { ok: false, error: "customerId, customerEmail and approvedAmount are required" };
  }
  if (merchantScope === "listed" && (!merchantName || !merchantUrl)) {
    return { ok: false, error: "merchantName and merchantUrl are required for a listed-scope mandate" };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(approvedAmount)) {
    return { ok: false, error: "approvedAmount must be a decimal with up to 2 places" };
  }

  const merchant = merchantScope === "any"
    ? { name: "Pravvar Agent", url: "https://pravvar.dev", countryCodeIso2: "US" }
    : { name: merchantName, url: merchantUrl, countryCodeIso2: "US" };

  const req: CreateSessionRequest = {
    userId: customerId,
    userEmail: customerEmail,
    totalAmount: approvedAmount,
    currency,
    integrationType: "full_checkout",
    mandateSetup: { recurringFrequency: "one_time", merchantScope },
    purchaseContext: [
      {
        merchantDetails: merchant,
        productDetails: [{ description: `Mandate for ${merchant.name}`, unitPrice: approvedAmount }],
      },
    ],
  };

  try {
    const session = await prava.createSession(req);
    return { ok: true, session, customerId, approvedAmount };
  } catch (err) {
    return serverError(err, "failed to create Prava session");
  }
}
