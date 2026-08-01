import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { money, formatDate, shortHash } from "@/lib/format";
import { outcomeTone } from "@/lib/tone";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const store = getStore();
  if (!store) return <EnvBanner missing={["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]} />;

  const [proposals, receipts] = await Promise.all([store.listProposals(), store.listReceipts()]);

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Ledger</p>
          <h1>Audit</h1>
          <p className="sub">The durable trail: what the agent proposed, what the policy decided, what was paid.</p>
        </div>
      </div>

      <div className="card">
        <h2>Proposals</h2>
        {proposals.length === 0 ? (
          <div className="empty">
            No proposals yet. Once the scout agent runs a real discovery, its picks and the policy decision
            land here.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Proposal</th>
                <th>Request</th>
                <th>Status</th>
                <th>Decision</th>
                <th>Selected</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {proposals.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{shortHash(p.id)}</td>
                  <td>{p.request}</td>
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
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Receipts</h2>
        {receipts.length === 0 ? (
          <div className="empty">No receipts yet. An approved purchase writes one here with its Prava metadata.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Merchant</th>
                <th>Amount</th>
                <th>Decision</th>
                <th>Prava</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.receiptId}>
                  <td className="mono">{shortHash(r.receiptId)}</td>
                  <td>{r.intent.product.merchantName}</td>
                  <td>{money(r.intent.amount)}</td>
                  <td>
                    <span className={`badge ${outcomeTone(r.decision.decision)}`}>{r.decision.decision}</span>
                  </td>
                  <td>
                    {r.prava ? (
                      <span className="badge ok">
                        {r.prava.status} · {r.prava.reportedOutcome ?? "unreported"}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="muted">{formatDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
