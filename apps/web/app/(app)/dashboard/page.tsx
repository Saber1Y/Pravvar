import Link from "next/link";
import { getStore } from "@/lib/db";
import { EnvBanner } from "@/lib/banner";
import { money, formatDate, shortHash } from "@/lib/format";
import { outcomeTone } from "@/lib/tone";
import { SpendChart, DonutChart, type DonutSegment } from "@/components/charts";

export const dynamic = "force-dynamic";

const DAYS_MS = 24 * 60 * 60 * 1000;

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
  const activePolicies = policies.filter((p) => p.status === "ACTIVE").length;

  const now = Date.now();
  const startOfDay = (t: number): number => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();
  const todayStart = startOfDay(now);
  const proposalsToday = proposals.filter((p) => startOfDay(new Date(p.createdAt).getTime()) === todayStart).length;
  const spentWeek = receipts
    .filter((r) => todayStart - startOfDay(new Date(r.createdAt).getTime()) < 7 * DAYS_MS)
    .reduce((sum, r) => sum + r.intent.amount, 0);

  const spendDays: { label: string; amount: number }[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const dayStart = todayStart - i * DAYS_MS;
    const dayEnd = dayStart + DAYS_MS;
    const amount = receipts
      .filter((r) => {
        const t = startOfDay(new Date(r.createdAt).getTime());
        return t >= dayStart && t < dayEnd;
      })
      .reduce((sum, r) => sum + r.intent.amount, 0);
    spendDays.push({ label: new Date(dayStart).toLocaleDateString("en-US", { weekday: "short" }), amount });
  }

  const segments: DonutSegment[] = [];
  const counts = new Map<string, number>();
  for (const p of proposals) {
    const d = p.decision?.decision ?? "PENDING";
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  for (const [decision, value] of counts) {
    segments.push({ label: decision, value, color: segmentColor(decision) });
  }

  const recent = proposals.slice(0, 8);

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Overview</p>
          <h1>Dashboard</h1>
          <p className="sub">Policy-gated agentic commerce — approve a merchant once, your agent buys within the rules.</p>
        </div>
        <Link className="btn" href="/agent">
          Run scout →
        </Link>
      </div>

      <div className="grid">
        <div className="stat">
          <div className="value">{activePolicies}</div>
          <div className="label">Active policies</div>
          {policies.length > 0 && (
            <span className={`delta ${activePolicies > 0 ? "ok" : "warn"}`}>
              {policies.length} total
            </span>
          )}
        </div>
        <div className="stat">
          <div className="value">{proposals.length}</div>
          <div className="label">Proposals</div>
          {proposalsToday > 0 && <span className="delta ok">{proposalsToday} today</span>}
        </div>
        <div className="stat">
          <div className="value">{receipts.length}</div>
          <div className="label">Receipts</div>
          {spentWeek > 0 && <span className="delta ok">{money(spentWeek)} / 7d</span>}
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

      <div className="chart-row">
        <div className="card">
          <div className="card-head">
            <h2>Committed spend · 7 days</h2>
            {spentWeek > 0 && <span className="badge ok">{money(spentWeek)}</span>}
          </div>
          {receipts.length === 0 ? (
            <div className="empty">
              No receipts yet — an approved purchase writes the committed amount here. Run the scout agent once a
              mandate is approved.
            </div>
          ) : (
            <SpendChart days={spendDays} />
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Policy decisions</h2>
            <span className="badge">{proposals.length}</span>
          </div>
          <DonutChart segments={segments} />
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Recent proposals</h2>
          <Link href="/audit" className="muted" style={{ fontSize: 12.5 }}>
            Full audit →
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty">No proposals yet. The scout agent will populate this once it runs against a real request.</div>
        ) : (
          <div className="table-scroll">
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
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Approved mandates</h2>
          <Link href="/mandates" className="muted" style={{ fontSize: 12.5 }}>
            Manage →
          </Link>
        </div>
        {mandates.length === 0 ? (
          <div className="empty">
            No Prava mandates yet. Head to <a href="/mandates">Mandates</a> to approve a merchant once.
          </div>
        ) : (
          <div className="table-scroll">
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
          </div>
        )}
      </div>
    </div>
  );
}

function segmentColor(decision: string): string {
  if (decision === "APPROVED") return "var(--ok)";
  if (decision.startsWith("ESCALATED_") || decision.startsWith("REJECTED_")) return "var(--warn)";
  if (decision.startsWith("BLOCKED_")) return "var(--bad)";
  return "var(--muted)";
}
