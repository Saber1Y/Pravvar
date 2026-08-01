"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: IconDashboard },
  { href: "/agent", label: "Scout agent", icon: IconCompass },
  { href: "/policies", label: "Policies", icon: IconShield },
  { href: "/mandates", label: "Mandates", icon: IconKey },
  { href: "/audit", label: "Audit", icon: IconReceipt },
];

export function Sidebar(): React.ReactElement {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const close = (): void => setOpen(false);

  return (
    <>
      <button
        type="button"
        className="sidebar-toggle"
        aria-label="Toggle navigation"
        onClick={() => setOpen(true)}
      >
        <span />
        <span />
        <span />
      </button>

      {open && <div className="sidebar-overlay" onClick={close} aria-hidden="true" />}

      <aside className={`sidebar${open ? " open" : ""}`}>
        <div className="sidebar-brand">
          <Link href="/" onClick={close}>
            <span className="brand-mark">P</span>
            <span className="brand-name">
              Prav<span>var</span>
            </span>
          </Link>
          <button type="button" className="sidebar-close" onClick={close} aria-label="Close navigation">
            ×
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className={`nav-item${active ? " active" : ""}`} onClick={close}>
                <Icon />
                <span>{item.label}</span>
                {active && <span className="nav-indicator" />}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="foot-row">
            <span className="dot live" />
            <span>Sandbox · Prava</span>
          </div>
          <div className="foot-row muted">Deterministic policy engine</div>
        </div>
      </aside>
    </>
  );
}

function IconDashboard(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <rect x="13" y="3" width="8" height="5" rx="2" />
      <rect x="13" y="10" width="8" height="11" rx="2" />
      <rect x="3" y="13" width="8" height="8" rx="2" />
    </svg>
  );
}

function IconCompass(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5" />
    </svg>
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

function IconReceipt(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21V3z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}
