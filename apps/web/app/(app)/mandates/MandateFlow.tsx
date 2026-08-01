"use client";

import { useActionState } from "react";
import { createMandateSessionAction, type MandateSetupResult } from "../actions";
import { MandateApproval } from "./MandateApproval";

/** The approve-a-merchant-once flow: form → Prava iframe → persisted mandate. */
export function MandateFlow(): React.ReactElement {
  const [state, formAction, pending] = useActionState<MandateSetupResult, FormData>(
    createMandateSessionAction,
    { ok: false },
  );

  if (state.ok && state.session && state.customerId) {
    return (
      <MandateApproval
        session={state.session}
        customerId={state.customerId}
        approvedAmount={state.approvedAmount ?? ""}
      />
    );
  }

  return (
    <form action={formAction} style={{ marginTop: 18 }}>
      <h2>Approve a merchant once</h2>
      <p className="sub">After this single approval, the agent can buy from this merchant without passkeys.</p>
      {state.error && <div className="banner">{state.error}</div>}

      <div className="row" style={{ alignItems: "flex-start" }}>
        <label style={{ flex: 1 }}>
          Customer id
          <input name="customerId" required placeholder="cust_saber" />
        </label>
        <label style={{ flex: 1 }}>
          Customer email
          <input name="customerEmail" type="email" required placeholder="owner@example.com" />
        </label>
      </div>
      <label>
        Merchant scope
        <select name="merchantScope" defaultValue="listed">
          <option value="listed">Listed merchant only (recommended)</option>
          <option value="any">Any merchant (let the agent choose)</option>
        </select>
      </label>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <label style={{ flex: 1 }}>
          Merchant name
          <input name="merchantName" placeholder="B&H Photo Video" />
        </label>
        <label style={{ flex: 2 }}>
          Merchant URL
          <input name="merchantUrl" type="url" placeholder="https://www.bhphotovideo.com" />
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <label>
          Approved amount
          <input name="approvedAmount" required inputMode="decimal" placeholder="1000.00" />
        </label>
        <label>
          Currency
          <select name="currency" defaultValue="USD">
            <option>USD</option>
          </select>
        </label>
      </div>

      <button type="submit" disabled={pending}>
        {pending ? "Opening Prava…" : "Open Prava approval"}
      </button>
    </form>
  );
}
