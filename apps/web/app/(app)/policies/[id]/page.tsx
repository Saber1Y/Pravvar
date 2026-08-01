import Link from "next/link";
import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { money, formatDate } from "@/lib/format";
import { policyTone } from "@/lib/tone";
import { setPolicyStatusAction } from "../../actions";
import type { PolicyStatus } from "@pravvar/shared-types";

export const dynamic = "force-dynamic";

export default async function PolicyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = getStore();
  if (!store) return <EnvBanner missing={["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]} />;

  const policy = await store.getPolicy(id);
  if (!policy) {
    return (
      <div>
        <h1>Policy not found</h1>
        <p className="sub">
          <Link href="/policies">← Back to policies</Link>
        </p>
      </div>
    );
  }

  const rules = policy.rules;
  const toggleTo: PolicyStatus = policy.status === "ACTIVE" ? "PAUSED" : "ACTIVE";

  return (
    <div>
      <Link href="/policies" className="muted" style={{ fontSize: 13 }}>
        ← Policies
      </Link>
      <div className="page-head" style={{ marginTop: 8 }}>
        <div>
          <p className="kicker">Rulebook</p>
          <h1>
            Policy <span className="mono">{id.slice(0, 8)}</span>
          </h1>
          <p className="sub">
            Status <span className={`badge ${policyTone(policy.status)}`}>{policy.status}</span> · version {policy.version}
          </p>
        </div>
        <form action={setPolicyStatusAction.bind(null, id, toggleTo)}>
          <button type="submit" className="ghost">
            {toggleTo === "ACTIVE" ? "Activate" : "Pause"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Budget</h2>
        <p>
          {money(rules.budget.limit, rules.budget.currency)} per {rules.budget.period} · per-call cap{" "}
          {money(rules.perCallCap)} · escalate above {money(rules.escalateAbove)} · rate{" "}
          {rules.rateLimit.purchasesPerHour}/hr · same-merchant cooldown {rules.cooldowns.sameMerchantMin} min
        </p>
      </div>

      <div className="card">
        <h2>Rules (JSON)</h2>
        <pre>{JSON.stringify(rules, null, 2)}</pre>
      </div>
    </div>
  );
}
