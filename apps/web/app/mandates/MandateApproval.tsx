"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CreateSessionResponse } from "@pravvar/prava-client";
import { money } from "@/lib/format";

interface PollResult {
  readonly status: string;
  readonly mandate: { readonly id: string; readonly merchantName: string } | null;
}

/** Embeds the Prava authorize-only iframe and polls until the owner approves. */
export function MandateApproval({
  session,
  customerId,
  approvedAmount,
}: {
  readonly session: CreateSessionResponse;
  readonly customerId: string;
  readonly approvedAmount: string;
}): React.ReactElement {
  const router = useRouter();
  const [phase, setPhase] = useState<"waiting" | "approved" | "error">("waiting");
  const [message, setMessage] = useState("Waiting for the owner to approve in the Prava iframe…");
  const doneRef = useRef(false);

  useEffect(() => {
    const win = window.open(session.iframeUrl, "_blank", "noopener");
    if (win) win.opener = null;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      if (doneRef.current) return;
      try {
        const res = await fetch(
          `/api/mandates/poll?sessionId=${encodeURIComponent(session.sessionId)}&customerId=${encodeURIComponent(customerId)}`,
        );
        const data = (await res.json()) as PollResult;
        if (cancelled) return;
        if (data.mandate) {
          doneRef.current = true;
          setPhase("approved");
          setMessage(`Mandate ${data.mandate.id} approved for ${data.mandate.merchantName}.`);
          router.refresh();
          return;
        }
        if (data.status === "failed") {
          doneRef.current = true;
          setPhase("error");
          setMessage("The Prava session failed. Close this panel and try again.");
          return;
        }
      } catch {
        if (!cancelled) setMessage("Polling the Prava session failed — check the network, then refresh.");
      }
    };
    const timer = setInterval(() => void poll(), 2000);
    void poll();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [session.sessionId, customerId, router]);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Approve mandate</h2>
        {phase === "waiting" && <span className="badge warn">authorize-only · one-time</span>}
        {phase === "approved" && <span className="badge ok">approved</span>}
      </div>
      <p className="muted">
        Session <span className="mono">{session.sessionId}</span> · expires {session.expiresAt} · approved
        amount {money(Number(approvedAmount))} — this is the only approval this merchant will need.
      </p>
      {phase === "waiting" && (
        <>
          <p>
            The Prava approval opened in a new tab. If you don&apos;t see it,{" "}
            <a href={session.iframeUrl} target="_blank" rel="noopener noreferrer">
              open it here
            </a>
            , then complete the card and passkey steps there.
          </p>
          <p className="muted">{message}</p>
        </>
      )}
      {phase === "approved" && <p style={{ color: "var(--ok)" }}>{message}</p>}
      {phase === "error" && <p style={{ color: "var(--bad)" }}>{message}</p>}
    </div>
  );
}
