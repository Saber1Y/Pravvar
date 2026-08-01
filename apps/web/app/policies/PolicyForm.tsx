"use client";

import { useActionState } from "react";
import { upsertPolicyAction } from "../actions";
import { defaultPolicyRules } from "@/lib/policy-default";

export function PolicyForm(): React.ReactElement {
  const [state, formAction, pending] = useActionState(upsertPolicyAction, { ok: false });

  return (
    <form action={formAction}>
      {state.error && <div className="banner">{state.error}</div>}
      {state.ok && <div className="banner" style={{ color: "var(--ok)", borderColor: "rgba(63,185,127,0.4)" }}>Policy saved.</div>}

      <div className="row" style={{ alignItems: "flex-start" }}>
        <label style={{ flex: 1 }}>
          Name
          <input name="name" required placeholder="Scout hardware budget" />
        </label>
        <label style={{ flex: 1 }}>
          Agent id
          <input name="agentId" required placeholder="agent_scout" />
        </label>
        <label style={{ flex: 1 }}>
          Owner id
          <input name="ownerId" required placeholder="owner_saber" />
        </label>
        <label>
          Status
          <select name="status" defaultValue="ACTIVE">
            <option>ACTIVE</option>
            <option>PAUSED</option>
            <option>REVOKED</option>
          </select>
        </label>
      </div>

      <label>
        Rules (JSON — the exact PolicyRules the engine reads)
        <textarea name="rules" defaultValue={JSON.stringify(defaultPolicyRules(), null, 2)} spellCheck={false} />
      </label>

      <button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save policy"}
      </button>
    </form>
  );
}
