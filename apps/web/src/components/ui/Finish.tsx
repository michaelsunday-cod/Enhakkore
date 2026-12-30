'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cx } from './index';

/**
 * The end of an action, in the app's own terms:
 *
 *  - `done`: the server has confirmed it. A green circle and a tick.
 *  - `waiting`: it was received, but somebody still has to answer (a review, a payment
 *    check). A grey circle and a clock: never green, never a tick.
 *
 * Render it only once the server has answered. If it failed, show the reason beside the
 * form and keep what was typed. Small actions (joining, saving, voting) finish inside
 * their own button instead.
 */
export interface FinishProps {
  outcome: 'done' | 'waiting';
  title: string;
  body?: ReactNode;
  /** What is worth keeping: what, when, the reference. Empty values are left out. */
  facts?: { label: string; value: ReactNode }[];
  /** What is still to do (how to pay, what happens next). */
  children?: ReactNode;
  /** The next steps, the main one first. */
  actions?: ReactNode;
  /** `page`: the large mark, for the end of a whole journey. `panel`: in place of a form beside other content. */
  size?: 'page' | 'panel';
  testId?: string;
  /** `h1` when this is the whole page. */
  heading?: 'h1' | 'h2';
}

/** The main button and the quieter ones of a finish. */
export const FINISH_MAIN = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-acacia-600 px-5 py-2.5 text-center leading-snug font-bold text-white';
export const FINISH_OTHER = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-white px-5 py-2.5 text-center leading-snug font-semibold text-acacia-700';

export function Finish({ outcome, title, body, facts = [], children, actions, size = 'panel', testId = 'finish', heading: Heading = 'h2' }: FinishProps) {
  const news = useRef<HTMLHeadingElement>(null);
  const page = size === 'page';
  // The form that had the focus is gone: move to the news, so it is read out and in view.
  useEffect(() => news.current?.focus(), []);
  const rows = facts.filter((f) => f.value !== null && f.value !== undefined && f.value !== '');
  return (
    <div className={cx('grid justify-items-center text-center', page ? 'gap-6' : 'gap-4 rounded-2xl border border-line bg-white p-5')} data-testid={testId} data-outcome={outcome}>
      <FinishMark outcome={outcome} size={page ? 112 : 64} />
      <div className="enh-finish-words grid gap-2">
        <Heading ref={news} tabIndex={-1} className={cx('font-display text-balance text-acacia-700 outline-none', page ? 'text-[2rem] leading-[1.15]' : 'text-xl')} data-testid={`${testId}-title`}>{title}</Heading>
        {body && <div className={cx('leading-relaxed text-ink-soft', page ? 'text-base' : 'text-sm')}>{body}</div>}
      </div>
      {(rows.length > 0 || children || actions) && (
        <div className="enh-finish-facts grid w-full gap-4 text-left">
          {rows.length > 0 && (
            <dl className="divide-y divide-line rounded-2xl border border-line bg-white px-4">
              {rows.map((f) => (
                <div key={f.label} className="flex items-baseline justify-between gap-4 py-3 text-sm">
                  <dt className="shrink-0 text-ink-muted">{f.label}</dt>
                  <dd className="min-w-0 break-words text-right font-semibold text-ink">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {children}
          {actions && <div className="grid gap-2">{actions}</div>}
        </div>
      )}
    </div>
  );
}

/** The circle with its tick or clock. The movement is in globals.css and is off with Reduce Motion. */
export function FinishMark({ outcome, size }: { outcome: 'done' | 'waiting'; size: number }) {
  const done = outcome === 'done';
  return (
    <span aria-hidden className={cx('enh-finish-mark grid shrink-0 place-items-center rounded-full', done ? 'bg-[#15753a] text-white' : 'bg-sand text-ink-soft')} style={{ width: size, height: size }}>
      <svg width={size * 0.54} height={size * 0.54} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={done ? 3 : 2} strokeLinecap="round" strokeLinejoin="round">
        {done ? <path className="enh-finish-tick" pathLength={1} d="M4.5 12.5l5 5 10-11" /> : <><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></>}
      </svg>
    </span>
  );
}

/** The same, over the whole screen on a phone and as a card on a computer, for something that matters (a ticket). */
export function FinishDialog({ onClose, closeLabel = 'Done', actions, ...finish }: Omit<FinishProps, 'size'> & { onClose: () => void; closeLabel?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    // The page behind must not scroll under it.
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={label} className="enh-finish-dialog m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto bg-[#fbf9f5] text-ink sm:m-auto sm:h-fit sm:max-h-[90dvh] sm:w-[30rem] sm:rounded-3xl">
      <span id={label} className="sr-only">{finish.title}</span>
      <div className="grid min-h-full content-center px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] sm:p-8">
        <Finish
          {...finish}
          size="page"
          actions={<>{actions}<button type="button" onClick={() => dialog.current?.close()} className={actions ? FINISH_OTHER : FINISH_MAIN} data-testid={`${finish.testId ?? 'finish'}-primary`}>{closeLabel}</button></>}
        />
      </div>
    </dialog>
  );
}

/** A plain link styled as one of a finish's buttons. */
export function FinishLink({ href, main, children }: { href: string; main?: boolean; children: ReactNode }) {
  const look = main ? FINISH_MAIN : FINISH_OTHER;
  return /^https?:/.test(href) ? <a href={href} target="_blank" rel="noreferrer noopener" className={look}>{children}</a> : <Link href={href} className={look}>{children}</Link>;
}
