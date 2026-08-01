import Link from "next/link";
import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { policyTone } from "@/lib/tone";
export const dynamic = "force-dynamic";

export default async function PoliciesPage() {
  const store = getStore();
  if (!store) return <EnvBanner missing={["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]} />;

  const policies = await store.listPolicies();

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Rulebook</p>
          <h1>Policies</h1>
          <p className="sub">The deterministic rules every agent purchase is evaluated against.</p>
        </div>
        <Link className="btn" href="/policies/new">
          New policy
        </Link>
      </div>

      {policies.length === 0 ? (
        <div className="empty">
          No policies yet. Create one — the engine fail-closes ({" "}
          <span className="mono">BLOCKED_NO_ACTIVE_POLICY</span>) until an ACTIVE policy exists.
        </div>
      ) : (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Agent</th>
                <th>Budget</th>
                <th>Per-call</th>
                <th>Status</th>
                <th>Version</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/policies/${p.id}`}>{p.name}</Link>
                  </td>
                  <td className="mono">{p.agentId}</td>
                  <td>
                    {money(p.rules.budget.limit, p.rules.budget.currency)} / {p.rules.budget.period}
                  </td>
                  <td>{money(p.rules.perCallCap)}</td>
                  <td>
                    <span className={`badge ${policyTone(p.status)}`}>{p.status}</span>
                  </td>
                  <td className="muted">{p.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function money(n: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
}
