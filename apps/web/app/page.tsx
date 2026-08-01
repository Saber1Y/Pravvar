import Link from "next/link";
import { getStore } from "@/lib/db";
import { Reveal } from "@/components/landing/Reveal";
import { Terminal } from "@/components/landing/Terminal";
import { StatValue } from "@/components/landing/Stats";
import "./landing.css";

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    title: "Deterministic policy engine",
    body: "14 rules, evaluated in order, identical every time. Budget, per-call caps, category and merchant allowlists, cooldowns, rate limits — no LLM on the money path, ever.",
    icon: <IconShield />,
  },
  {
    title: "Approve once, buy forever",
    body: "A Prava mandate means one passkey approval. After that the agent mints a fresh single-use card per purchase — no per-purchase friction, no stored credentials.",
    icon: <IconKey />,
  },
  {
    title: "Real discovery, ranked",
    body: "Live SerpAPI shopping results scored by Groq, with reasoning for every pick. No mocked data: the products, prices, and merchants are real.",
    icon: <IconSearch />,
  },
  {
    title: "Single-use cards",
    body: "Every approved purchase is a new virtual card with its own token and dynamic CVV, scoped to exactly one merchant and amount.",
    icon: <IconCard />,
  },
  {
    title: "Fail-closed by design",
    body: "No active policy, no products, no mandate, or a non-approved decision ends the run with an explicit result. A purchase is never fabricated.",
    icon: <IconLock />,
  },
  {
    title: "Durable audit trail",
    body: "Proposals, decisions, intents, and receipts land in Supabase with intent hashes — a replayable record of what the agent wanted and why.",
    icon: <IconReceipt />,
  },
];

const STEPS = [
  { n: "01", title: "Set the rules", body: "Define a policy: budget, per-call caps, allowed categories and merchants, cooldowns, and rate limits." },
  { n: "02", title: "Approve a mandate", body: "Owner approves the merchant once with a passkey. The agent gets standing spend authorization within your caps." },
  { n: "03", title: "Ask your agent", body: "Give a natural-language request. It discovers real products, ranks them, and proposes the best pick." },
  { n: "04", title: "Buy within the rules", body: "The policy engine decides, a single-use card is minted against the mandate, and the receipt lands in the audit trail." },
];

const INTEGRATIONS = ["SerpAPI", "Groq", "Prava", "Visa", "Supabase", "Next.js", "FIDO2"];

export default async function LandingPage() {
  const store = getStore();
  let policies = 0;
  let proposals = 0;
  let receipts = 0;
  let spent = 0;
  if (store) {
    const [p, pr, r] = await Promise.all([store.listPolicies(), store.listProposals(), store.listReceipts()]);
    policies = p.filter((x) => x.status === "ACTIVE").length;
    proposals = pr.length;
    receipts = r.length;
    spent = r.filter((x) => x.decision.decision === "APPROVED").reduce((s, x) => s + x.intent.amount, 0);
  }

  return (
    <div className="landing">
      <div className="l-bg" aria-hidden="true">
        <div className="l-blob blob-a" />
        <div className="l-blob blob-b" />
        <div className="l-grid" />
      </div>

      <nav className="l-nav">
        <Link className="l-brand" href="/">
          <span className="brand-mark">P</span>
          <span className="brand-name">
            Prav<span>var</span>
          </span>
        </Link>
        <div className="l-nav-links">
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
        </div>
        <Link className="btn" href="/dashboard">
          Open dashboard
        </Link>
      </nav>

      <header className="l-hero">
        <Reveal>
          <div className="l-pill">
            <span className="dot live" />
            Policy-gated agentic commerce
          </div>
        </Reveal>
        <Reveal delay={80}>
          <h1 className="l-title">
            Let your agent buy.
            <br />
            <span className="grad">Keep the rules.</span>
          </h1>
        </Reveal>
        <Reveal delay={160}>
          <p className="l-sub">
            Pravvar is a policy engine between your AI agent and real money. Define the budget once, approve a
            merchant once, and let the scout discover, rank, and purchase with a fresh single-use card — every
            decision deterministic, every step auditable.
          </p>
        </Reveal>
        <Reveal delay={240}>
          <div className="l-cta">
            <Link className="btn l-btn-primary" href="/dashboard">
              Open the dashboard →
            </Link>
            <Link className="btn ghost l-btn-ghost" href="/agent">
              Run a live scout
            </Link>
          </div>
        </Reveal>
      </header>

      <Reveal delay={200}>
        <div className="l-terminal-wrap">
          <Terminal />
        </div>
      </Reveal>

      <section className="l-stats" aria-label="Live numbers">
        <div className="l-stat">
          <div className="l-stat-value">
            <StatValue value={policies} />
          </div>
          <div className="l-stat-label">Active policies</div>
        </div>
        <div className="l-stat">
          <div className="l-stat-value">
            <StatValue value={proposals} />
          </div>
          <div className="l-stat-label">Proposals evaluated</div>
        </div>
        <div className="l-stat">
          <div className="l-stat-value">
            <StatValue value={receipts} />
          </div>
          <div className="l-stat-label">Receipts written</div>
        </div>
        <div className="l-stat">
          <div className="l-stat-value">
            <StatValue value={spent} money />
          </div>
          <div className="l-stat-label">Committed to merchants</div>
        </div>
      </section>

      <section className="l-section" id="features">
        <Reveal>
          <p className="l-kicker">Why Pravvar</p>
          <h2 className="l-h2">The guardrails between your agent and its wallet</h2>
        </Reveal>
        <div className="l-features">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={(i % 3) * 80}>
              <div className="l-feature">
                <div className="l-feature-icon">{f.icon}</div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="l-section" id="how">
        <Reveal>
          <p className="l-kicker">How it works</p>
          <h2 className="l-h2">From natural language to a settled purchase</h2>
        </Reveal>
        <div className="l-how">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 90}>
              <div className="l-how-step">
                <span className="l-how-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="l-section l-marquee-section">
        <p className="l-kicker" style={{ textAlign: "center" }}>
          Real integrations
        </p>
        <div className="l-marquee">
          <div className="l-marquee-track">
            {[...INTEGRATIONS, ...INTEGRATIONS].map((name, i) => (
              <span className="l-marquee-item" key={`${name}-${i}`}>
                {name}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="l-cta-band">
        <Reveal>
          <h2 className="l-h2">Approve a merchant once. Let the agent do the rest.</h2>
          <p className="l-sub" style={{ margin: "10px auto 0", maxWidth: 560 }}>
            Watch a live run: real products, a deterministic decision, and a single-use card against an approved
            mandate — all in your dashboard.
          </p>
          <div className="l-cta" style={{ justifyContent: "center", marginTop: 24 }}>
            <Link className="btn l-btn-primary" href="/dashboard">
              Open the dashboard →
            </Link>
          </div>
        </Reveal>
      </section>

      <footer className="l-footer">
        <span className="brand-name">
          Prav<span>var</span>
        </span>
        <span className="muted">Policy-gated agentic commerce · sandbox build</span>
      </footer>
    </div>
  );
}

function IconShield(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
      <path d="M9.5 12l2 2 3.5-4" />
    </svg>
  );
}

function IconKey(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="8" cy="15" r="4.5" />
      <path d="M11 12L20 3" />
      <path d="M17 7l2.5 2.5M14 10l2 2" />
    </svg>
  );
}

function IconSearch(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l5 5" />
      <path d="M8.5 11a2.5 2.5 0 012.5-2.5" />
    </svg>
  );
}

function IconCard(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 10h18M7 15h4" />
    </svg>
  );
}

function IconLock(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="5" y="10" width="14" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 018 0v3" />
    </svg>
  );
}

function IconReceipt(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21V3z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}
