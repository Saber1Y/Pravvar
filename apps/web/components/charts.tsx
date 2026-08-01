interface SpendDay {
  readonly label: string;
  readonly amount: number;
}

/** Vertical bar chart of committed spend per day. Pure markup + CSS animation. */
export function SpendChart({ days }: { readonly days: readonly SpendDay[] }): React.ReactElement {
  const max = Math.max(1, ...days.map((d) => d.amount));
  return (
    <div className="bar-chart">
      {days.map((d, i) => {
        const pct = d.amount > 0 ? Math.max(8, Math.round((d.amount / max) * 100)) : 0;
        return (
          <div className="bar-col" key={d.label}>
            <div className="bar-val">{d.amount > 0 ? `$${d.amount}` : ""}</div>
            <div className="bar-track">
              <div
                className={d.amount > 0 ? "bar" : "bar empty"}
                style={{
                  height: d.amount > 0 ? `${pct}%` : undefined,
                  animationDelay: `${i * 60}ms`,
                }}
                title={d.amount > 0 ? `${d.label}: $${d.amount}` : d.label}
              />
            </div>
            <div className="bar-day">{d.label}</div>
          </div>
        );
      })}
    </div>
  );
}

export interface DonutSegment {
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

/** Ring chart of decision outcomes built from a conic-gradient. Pure CSS, no SVG. */
export function DonutChart({ segments }: { readonly segments: readonly DonutSegment[] }): React.ReactElement {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) {
    return (
      <div className="donut-wrap">
        <div className="donut empty">
          <DonutHole />
        </div>
        <div className="empty" style={{ padding: 0 }}>
          No policy decisions yet — run the scout agent.
        </div>
      </div>
    );
  }

  let cursor = 0;
  const stops: string[] = [];
  for (const s of segments) {
    if (s.value <= 0) continue;
    const from = (cursor / total) * 100;
    cursor += s.value;
    const to = (cursor / total) * 100;
    stops.push(`${s.color} ${from}% ${to}%`);
  }

  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${stops.join(", ")})` }}>
        <DonutHole />
      </div>
      <div className="donut-legend">
        {segments.map((s) => (
          <div className="legend-item" key={s.label}>
            <span className="legend-swatch" style={{ background: s.color }} />
            <span>{s.label}</span>
            <b>{s.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function DonutHole(): React.ReactElement {
  return (
    <div
      style={{
        position: "absolute",
        inset: "50% auto auto 50%",
        width: "104px",
        height: "104px",
        transform: "translate(-50%, -50%)",
        borderRadius: "50%",
        background: "var(--panel)",
        border: "1px solid var(--border)",
      }}
    />
  );
}
