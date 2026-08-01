import { NextResponse } from "next/server";
import type { MandateSummary } from "@pravvar/prava-client";
import { getStore } from "@/lib/db";
import { getPrava } from "@/lib/prava";

export const dynamic = "force-dynamic";

/**
 * Poll a mandate-setup session. While the owner is still in the iframe the status stays
 * "pending"/"awaiting_result"; once approved, the newly active mandate is persisted and returned.
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId");
  const customerId = url.searchParams.get("customerId");
  if (!sessionId || !customerId) {
    return NextResponse.json({ error: "sessionId and customerId are required" }, { status: 400 });
  }

  const prava = getPrava();
  if (!prava) return NextResponse.json({ error: "PRAVA_SECRET_KEY not configured" }, { status: 500 });

  try {
    const result = await prava.getPaymentResult(sessionId);
    if (result.status === "completed" || result.status === "awaiting_result") {
      const mandates = await prava.listMandates(customerId);
      const active = mandates.find((m: MandateSummary) => m.status === "active");
      if (active) {
        const store = getStore();
        if (store) {
          await store.saveMandate({
            customerId,
            mandateId: active.id,
            merchantName: active.merchantName,
            merchantScope: active.merchantScope,
            approvedAmount: Number(active.approvedAmount),
            currency: active.currency,
            status: active.status,
            sessionId,
          });
        }
        return NextResponse.json({ status: result.status, mandate: active });
      }
    }
    return NextResponse.json({ status: result.status, mandate: null });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `poll failed: ${message}` }, { status: 502 });
  }
}
