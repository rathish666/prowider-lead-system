import type { Metadata } from "next";
import Link from "next/link";
import { Inter } from "next/font/google";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Prowider — Lead Distribution Platform",
  description: "Lead generation and automatic distribution for service providers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body className="min-h-screen">
        <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <Link href="/request-service" className="flex shrink-0 items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-[var(--accent)] text-[15px] font-bold tracking-tight text-white shadow-[0_1px_2px_rgba(16,24,40,0.2)]">
                P
              </span>
              <span className="leading-tight">
                <span className="block text-[15px] font-semibold tracking-[-0.01em] text-ink">
                  Prowider
                </span>
                <span className="hidden text-[11px] text-muted sm:block">
                  Lead distribution platform
                </span>
              </span>
            </Link>
            <SiteNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>

        <footer className="mt-16 border-t border-line bg-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-2.5">
              <span className="grid h-6 w-6 place-items-center rounded-[6px] bg-[var(--accent)] text-[11px] font-bold text-white">
                P
              </span>
              <span className="text-xs text-muted">
                Prowider — lead generation and automatic distribution.
              </span>
            </div>
            <p className="text-xs text-[var(--muted-light)]">Next.js · PostgreSQL · Prisma</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
