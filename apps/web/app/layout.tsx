import type { Metadata } from "next";
import { Sora } from "next/font/google";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Pravvar",
  description: "Policy-gated agentic commerce — approve a merchant once, let your agent buy within your rules.",
};

const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  display: "swap",
  weight: ["300", "400", "500", "600", "700", "800"],
});

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={sora.variable}>
      <body>
        <Sidebar />
        <main className="content">
          <div className="page">{children}</div>
        </main>
      </body>
    </html>
  );
}
