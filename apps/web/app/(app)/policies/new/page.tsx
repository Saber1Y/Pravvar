import Link from "next/link";
import { PolicyForm } from "../PolicyForm";

export const metadata = { title: "New policy · Pravvar" };

export default function NewPolicyPage() {
  return (
    <div>
      <Link href="/policies" className="muted" style={{ fontSize: 13 }}>
        ← Policies
      </Link>
      <div className="page-head" style={{ marginTop: 8 }}>
        <div>
          <p className="kicker">Rulebook</p>
          <h1>New policy</h1>
          <p className="sub">
            Every agent purchase is evaluated against an ACTIVE policy. The engine fail-closes with no policy
            in force.
          </p>
        </div>
      </div>
      <PolicyForm />
    </div>
  );
}
