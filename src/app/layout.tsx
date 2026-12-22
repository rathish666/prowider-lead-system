import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prowider — Lead Distribution System",
  description: "Lead generation and automatic distribution system for service providers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/request-service" className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
                P
              </span>
              <span>
                <span className="block text-base font-bold leading-tight text-slate-900">Prowider</span>
                <span className="block text-xs leading-tight text-slate-500">
                  Lead Generation &amp; Distribution
                </span>
              </span>
            </Link>
            <nav className="flex items-center gap-1 text-sm font-medium sm:gap-2">
              <Link
                href="/request-service"
                className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                Request Service
              </Link>
              <Link
                href="/dashboard"
                className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                Provider Dashboard
              </Link>
              <Link
                href="/test-tools"
                className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                Test Tools
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
