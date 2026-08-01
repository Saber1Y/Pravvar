import { RunAgent } from "./RunAgent";

export const metadata = { title: "Scout agent · Pravvar" };

export default function AgentPage() {
  return (
    <div>
      <div className="page-head">
        <div>
          <p className="kicker">Live agent</p>
          <h1>Scout agent</h1>
          <p className="sub">
            Real discovery (SerpAPI) → Groq ranking → the deterministic policy engine → a single-use Prava
            card against your approved mandate → receipt audit. One run, end to end.
          </p>
        </div>
      </div>
      <RunAgent />
    </div>
  );
}
