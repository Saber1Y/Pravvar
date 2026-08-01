import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { money, formatDate } from "@/lib/format";
import { MandateFlow } from "./MandateFlow";

export const dynamic = "force-dynamic";

export default async function MandatesPage() {
  const store = getStore();
  if (!store) return <EnvBanner missing={["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "PRAVA_SECRET_KEY"]} />;

  const mandates = await store.listMandates();

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Approvals</p>
          <h1>Mandates</h1>
          <p className="sub">
            Prava merchant mandates. Approve a merchant once in the Prava hosted approval; the agent then
            mints a single-use card per purchase with no per-purchase passkey.
          </p>
        </div>
      </div>

      <div className="card">
        {mandates.length === 0 ? (
          <div className="empty">No approved mandates yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Customer</th>
                <th>Approved</th>
                <th>Scope</th>
                <th>Status</th>
                <th>Approved at</th>
              </tr>
            </thead>
            <tbody>
              {mandates.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.merchantName} <span className="mono muted">{m.mandateId}</span>
                  </td>
                  <td className="mono">{m.customerId}</td>
                  <td>{money(m.approvedAmount, m.currency)}</td>
                  <td>
                    <span className="badge">{m.merchantScope}</span>
                  </td>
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

      <MandateFlow />
    </div>
  );
}
