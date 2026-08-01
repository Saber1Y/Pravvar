"use client";

import { useState } from "react";
import type { ScoutRunResult } from "@pravvar/scout-agent";
import { money, shortHash } from "@/lib/format";

interface RunResponse {
  error?: string;
  code?: string;
  proposal?: ScoutRunResult["proposal"];
  decision?: ScoutRunResult["decision"];
  payment?: ScoutRunResult["payment"];
  receipt?: ScoutRunResult["receipt"];
  summary?: string;
}

const STEPS = ["Discover", "Rank", "Policy", "Mint", "Receipt"];

function maskCard(token: string): string {
  return token.length > 8 ? `${token.slice(0, 4)}••••${token.slice(-4)}` : "••••";
}

export function RunAgent(): React.ReactElement {
  const [request, setRequest] = useState("a 4K monitor under $400 for photo editing");
  const [customerId, setCustomerId] = useState("");
  const [mandateId, setMandateId] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RunResponse | null>(null);

  const submit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request,
          customerId,
          ...(mandateId.trim() ? { mandateId: mandateId.trim() } : {}),
          ...(policyId.trim() ? { policyId: policyId.trim() } : {}),
        }),
      });
      setResult((await res.json()) as RunResponse);
    } catch (err) {
      setResult({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="pipeline">
        {STEPS.map((label, i) => {
          const state = busy ? (i < 2 ? "done" : i === 2 ? "now" : "") : "";
          return (
            <div key={label} className="step-wrap">
              <span className={`step ${state}`}>
                <span className="step-dot" />
                {label}
              </span>
              {i < STEPS.length - 1 && <span className="step-arrow">→</span>}
            </div>
          );
        })}
      </div>

      <form className="narrow" onSubmit={submit}>
        <label>
          What should the agent buy?
          <textarea
            style={{ minHeight: 90 }}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            spellCheck={false}
          />
        </label>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <label style={{ flex: 1 }}>
            Customer id (Prava mandate owner)
            <input value={customerId} onChange={(e) => setCustomerId(e.target.value)} placeholder="cust_saber" required />
          </label>
          <label style={{ flex: 1 }}>
            Mandate id (optional — resolved from active mandates)
            <input value={mandateId} onChange={(e) => setMandateId(e.target.value)} placeholder="mdt_…" />
          </label>
          <label style={{ flex: 1 }}>
            Policy id (optional — first ACTIVE policy)
            <input value={policyId} onChange={(e) => setPolicyId(e.target.value)} placeholder="…" />
          </label>
        </div>
        <button type="submit" disabled={busy}>
          {busy ? "Running the pipeline…" : "Run scout"}
        </button>
      </form>

      {busy && (
        <div className="card" style={{ marginTop: 18 }}>
          <div className="skeleton" style={{ height: 16, width: "45%", marginBottom: 12 }} />
          <div className="skeleton" style={{ height: 14, width: "90%", marginBottom: 8 }} />
          <div className="skeleton" style={{ height: 14, width: "75%" }} />
        </div>
      )}

      {!busy && result?.error && <div className="banner err">{result.error}</div>}

      {!busy && result?.summary && (
        <div className="card" style={{ marginTop: 18 }}>
          <h2>Result</h2>
          <p>{result.summary}</p>
        </div>
      )}

      {!busy && result?.decision && (
        <div className="card">
          <h2>Policy decision</h2>
          <p>
            <span className={`badge ${result.decision.decision === "APPROVED" ? "ok" : "bad"}`}>
              {result.decision.decision}
            </span>{" "}
            <span className="muted mono">
              {shortHash(result.decision.intentHash)} · policy {result.decision.policyId.slice(0, 8)} v
              {result.decision.policyVersion}
            </span>
          </p>
          <ul>
            {result.decision.reasons.map((r, i) => (
              <li key={i} className="muted">
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!busy && result?.proposal && (
        <div className="card">
          <div className="card-head">
            <h2>Discovery</h2>
            <span className="badge">
              {result.proposal.products.length} real products · top pick by ranker
            </span>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Product</th>
                  <th>Merchant</th>
                  <th>Price</th>
                  <th>Reasoning</th>
                </tr>
              </thead>
              <tbody>
                {result.proposal.products.slice(0, 5).map((p) => (
                  <tr key={p.rank}>
                    <td>{p.rank}</td>
                    <td>
                      {p.title}
                      <div className="muted mono" style={{ fontSize: 12 }}>
                        {p.merchantDomain}
                      </div>
                    </td>
                    <td>{p.merchant}</td>
                    <td>{money(p.price)}</td>
                    <td className="muted">{p.reasoning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!busy && result?.payment && (
        <div className="card">
          <h2>Card minted</h2>
          <p>
            Single-use card against mandate <span className="mono">{result.payment.mandateId}</span> for{" "}
            {money(Number(result.payment.amount))} — token{" "}
            <span className="mono">{maskCard(result.payment.credentials.token)}</span> · cvv{" "}
            <span className="mono">•••</span>
            {result.payment.deduplicated ? <span className="badge warn"> deduplicated replay</span> : null}
          </p>
        </div>
      )}

      {!busy && result?.receipt && (
        <div className="card">
          <h2>Receipt</h2>
          <p>
            <span className="mono">{shortHash(result.receipt.receiptId)}</span> · Prava status{" "}
            <span className="badge ok">{result.receipt.prava?.status}</span> · reported{" "}
            <span className="badge ok">{result.receipt.prava?.reportedOutcome}</span>
          </p>
        </div>
      )}
    </div>
  );
}
