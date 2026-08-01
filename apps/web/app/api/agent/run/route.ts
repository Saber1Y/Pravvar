import { NextResponse } from "next/server";
import { createScoutAgentFromEnv, ScoutError } from "@pravvar/scout-agent";
import "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface RunBody {
  request?: unknown;
  customerId?: unknown;
  mandateId?: unknown;
  policyId?: unknown;
}

/** Run the full scout loop: SerpAPI discovery → Groq ranking → policy engine → Prava card → receipt. */
export async function POST(req: Request): Promise<Response> {
  let body: RunBody;
  try {
    body = (await req.json()) as RunBody;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  if (typeof body.request !== "string" || body.request.trim().length === 0) {
    return NextResponse.json({ error: "request is required" }, { status: 400 });
  }
  if (typeof body.customerId !== "string" || body.customerId.trim().length === 0) {
    return NextResponse.json({ error: "customerId is required" }, { status: 400 });
  }
  if (body.mandateId !== undefined && typeof body.mandateId !== "string") {
    return NextResponse.json({ error: "mandateId must be a string" }, { status: 400 });
  }
  if (body.policyId !== undefined && typeof body.policyId !== "string") {
    return NextResponse.json({ error: "policyId must be a string" }, { status: 400 });
  }

  try {
    const scout = createScoutAgentFromEnv();
    const result = await scout.run({
      request: body.request,
      customerId: body.customerId,
      ...(typeof body.mandateId === "string" ? { mandateId: body.mandateId } : {}),
      ...(typeof body.policyId === "string" ? { policyId: body.policyId } : {}),
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = err instanceof ScoutError ? "SCOUT_ERROR" : "INTERNAL";
    return NextResponse.json({ error: message, code }, { status: code === "SCOUT_ERROR" ? 422 : 502 });
  }
}
