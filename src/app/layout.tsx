import type { Metadata } from "next";
import Link from "next/link";
import { Instrument_Sans, Instrument_Serif } from "next/font/google";
import { SiteNav } from "@/components/site-nav";
import "./globals.css";

const sans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Prowider — Lead Distribution Platform",
  description: "Lead generation and automatic distribution for service providers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <body className="min-h-screen">
        <header className="sticky top-0 z-30 border-b border-line bg-[#fbfaf7]/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-6">
            <Link href="/request-service" className="group flex shrink-0 items-center gap-3">
              <span className="relative grid h-9 w-9 place-items-center overflow-hidden rounded-[10px] bg-[var(--accent)] text-[19px] leading-none text-[#f7f3ea] shadow-[0_3px_10px_-3px_rgba(15,46,54,0.6)] transition-transform duration-300 group-hover:-translate-y-0.5">
                <span className="font-display">P</span>
                <span className="absolute right-1 top-1 h-1 w-1 rounded-full bg-[#d9b58c]" />
              </span>
              <span className="leading-tight">
                <span className="block text-[15px] font-semibold tracking-[-0.01em] text-ink">
                  Prowider
                </span>
                <span className="hidden text-[11px] tracking-[0.01em] text-muted sm:block">
                  Lead distribution platform
                </span>
              </span>
            </Link>
            <SiteNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-6 sm:py-12">{children}</main>

        <footer className="mt-20 border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-2.5">
              <span className="grid h-6 w-6 place-items-center rounded-[6px] bg-[var(--accent)] text-[11px] font-semibold text-white">
                P
              </span>
              <span className="text-xs text-muted">
                Prowider — lead generation and automatic distribution.
              </span>
            </div>
            <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--muted-light)]">
              Next.js · PostgreSQL · Prisma
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
