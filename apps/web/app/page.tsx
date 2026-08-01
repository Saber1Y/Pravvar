import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { money, formatDate, shortHash } from "@/lib/format";
import { outcomeTone } from "@/lib/tone";

export const dynamic = "force-dynamic";

export default async function Home() {
  const store = getStore();
  if (!store) return <EnvBanner missing={["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]} />;

  const [policies, proposals, receipts, mandates] = await Promise.all([
    store.listPolicies(),
    store.listProposals(),
    store.listReceipts(),
    store.listMandates(),
  ]);

  const approved = receipts.filter((r) => r.decision.decision === "APPROVED");
  const totalSpent = approved.reduce((sum, r) => sum + r.intent.amount, 0);
  const recent = proposals.slice(0, 8);

  return (
    <div>
      <h1>Dashboard</h1>
      <p className="sub">Policy-gated agentic commerce — approve a merchant once, your agent buys within the rules.</p>

      <div className="grid">
        <div className="stat">
          <div className="value">{policies.length}</div>
          <div className="label">Policies</div>
        </div>
        <div className="stat">
          <div className="value">{proposals.length}</div>
          <div className="label">Proposals</div>
        </div>
        <div className="stat">
          <div className="value">{receipts.length}</div>
          <div className="label">Receipts</div>
        </div>
        <div className="stat">
          <div className="value">{money(totalSpent)}</div>
          <div className="label">Total committed</div>
        </div>
        <div className="stat">
          <div className="value">{mandates.length}</div>
          <div className="label">Approved mandates</div>
        </div>
      </div>

      <div className="card">
        <h2>Recent proposals</h2>
        {recent.length === 0 ? (
          <div className="empty">No proposals yet. The scout agent will populate this once it runs against a real request.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Request</th>
                <th>Status</th>
                <th>Decision</th>
                <th>Top pick</th>
                <th>Price</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{shortHash(p.id)}</td>
                  <td>
                    <span className="badge">{p.status}</span>
                  </td>
                  <td>
                    {p.decision ? (
                      <span className={`badge ${outcomeTone(p.decision.decision)}`}>{p.decision.decision}</span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{p.selected?.title ?? "—"}</td>
                  <td>{p.selected ? money(p.selected.price) : "—"}</td>
                  <td className="muted">{formatDate(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Approved mandates</h2>
        {mandates.length === 0 ? (
          <div className="empty">
            No Prava mandates yet. Head to <a href="/mandates">Mandates</a> to approve a merchant once.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Customer</th>
                <th>Approved</th>
                <th>Status</th>
                <th>Approved at</th>
              </tr>
            </thead>
            <tbody>
              {mandates.map((m) => (
                <tr key={m.id}>
                  <td>{m.merchantName}</td>
                  <td className="mono">{m.customerId}</td>
                  <td>{money(m.approvedAmount, m.currency)}</td>
                  <td>
                    <span className="badge ok">{m.status}</span>
                  </td>
                  <td className="muted">{formatDate(m.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
