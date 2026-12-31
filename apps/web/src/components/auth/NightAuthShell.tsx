import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandMark, WeavingMark } from '@/components/brand/BrandMark';

/**
 * The account pages: black in every theme, like the icon and the opening. The mark gathers, one
 * line says what Enhakkore is for, and a single card holds the form. Side by side on a computer,
 * stacked on a phone, where `compact` keeps the longer forms near the top.
 */
export function NightAuthShell({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className="bleed-x brand-ground th-dark min-h-[100svh]">
      <div className="mx-auto flex min-h-[100svh] w-full max-w-6xl flex-col px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-8 lg:px-12">
        <header className="flex items-center justify-between gap-4 px-2">
          <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-[1.0625rem] font-bold tracking-[-0.02em] text-white" aria-label="Enhakkore home"><BrandMark size={26} />Enhakkore</Link>
          <Link href="/" className="inline-flex min-h-11 items-center text-[0.875rem] font-medium text-[color:var(--t-muted)] hover:text-white">Back to site</Link>
        </header>
        <div className="flex flex-1 flex-col gap-6 lg:flex-row lg:items-center lg:justify-between lg:gap-16">
          <section className={`${compact ? 'hidden lg:flex' : 'flex py-8'} flex-1 flex-col items-center justify-center text-center lg:sticky lg:top-0 lg:h-[calc(100svh-4rem)] lg:self-start lg:items-start lg:text-left`}>
            <WeavingMark className="h-24 w-24 text-white lg:h-40 lg:w-40" />
            <p className="mt-5 text-[2.5rem] font-bold leading-[1.02] tracking-[-0.03em] text-white lg:mt-8 lg:text-[4.5rem]">Come meet,<br />play &amp; belong</p>
          </section>
          <main id="main" className="mx-auto w-full max-w-[27.5rem] pb-2 lg:mx-0">
            <div className="rounded-3xl bg-white px-5 py-6 text-[#0b0e16] sm:px-8 sm:py-8">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
