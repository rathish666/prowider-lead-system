import type { Metadata } from "next";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prowider — Lead Distribution Platform",
  description: "Lead generation and automatic distribution for service providers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="sticky top-0 z-20 border-b border-line bg-white">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5 sm:px-6">
            <Link href="/request-service" className="flex shrink-0 items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-[6px] bg-[var(--accent)] text-[13px] font-semibold text-white">
                P
              </span>
              <span className="leading-tight">
                <span className="block text-[15px] font-semibold tracking-tight text-ink">
                  Prowider
                </span>
                <span className="hidden text-[11px] text-muted sm:block">Lead distribution platform</span>
              </span>
            </Link>
            <SiteNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-6">{children}</main>

        <footer className="mt-16 border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-5 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>Prowider — lead generation and automatic distribution.</span>
            <span>Next.js · PostgreSQL · Prisma</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
