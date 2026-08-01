import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pravvar",
  description: "Policy-gated agentic commerce — approve a merchant once, let your agent buy within your rules.",
};

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/agent", label: "Scout" },
  { href: "/policies", label: "Policies" },
  { href: "/mandates", label: "Mandates" },
  { href: "/audit", label: "Audit" },
];

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <nav className="topbar">
          <Link className="brand" href="/">
            Prav<span>var</span>
          </Link>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href}>
              {n.label}
            </Link>
          ))}
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
