"use client";

import { useEffect, useState } from "react";

const STEPS = [
  { tag: "discover", text: 'SerpAPI · google_shopping → 25 real products for "a 4K monitor under $400"' },
  { tag: "rank", text: "Groq · scored 25 candidates, picked the best fit (llama-3.3-70b)" },
  { tag: "policy", text: "engine · intentHash 0x3f9a… evaluated → APPROVED (budget ✓ cap ✓ category ✓)" },
  { tag: "mint", text: "prava · single-use card minted against mandate — token 4021••••0911" },
  { tag: "settle", text: "audit · receipt written to the durable ledger · visa confirmation 7W2A" },
];

/** A live-looking pipeline that types out each agent step, then loops. Pure CSS/JS, no deps. */
export function Terminal(): React.ReactElement {
  const [step, setStep] = useState(0);
  const [chars, setChars] = useState(0);

  useEffect(() => {
    const text = STEPS[step]?.text ?? "";
    if (chars >= text.length) {
      const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 1400);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setChars((c) => c + 2), 18);
    return () => clearTimeout(t);
  }, [chars, step]);

  const current = STEPS[step] ?? STEPS[0]!;
  const done = chars >= current.text.length;

  return (
    <div className="terminal" aria-hidden="true">
      <div className="terminal-bar">
        <span className="t-dot red" />
        <span className="t-dot yellow" />
        <span className="t-dot green" />
        <span className="terminal-title">pravvar scout · live run</span>
      </div>
      <div className="terminal-body">
        {STEPS.slice(0, step).map((s, i) => (
          <div className="t-line done" key={`${i}-${s.tag}`}>
            <span className="t-tag">{s.tag}</span>
            <span>{s.text}</span>
          </div>
        ))}
        <div className="t-line now">
          <span className="t-tag">{current.tag}</span>
          <span>
            {current.text.slice(0, chars)}
            <span className="t-caret" />
          </span>
        </div>
        {done && <div className="t-line result">✓ run complete — policy-gated purchase, end to end</div>}
      </div>
    </div>
  );
}
