'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

// The chat code loads only when someone opens Nia.
const NiaChat = dynamic(() => import('./NiaChat').then((m) => m.NiaChat), { ssr: false, loading: () => <p className="p-6 text-center text-sm text-white/70">Opening Nia…</p> });

interface Nia { enabled: boolean; open: boolean; toggle: (from: HTMLElement) => void }
const Context = createContext<Nia>({ enabled: false, open: false, toggle: () => undefined });

/**
 * Nia for the whole website: one chat panel, opened by the icon in the top bar.
 * It lives here, not in the bar, so a bar that hides or blurs while the page
 * scrolls never takes the panel with it. Nothing of Nia floats over a page.
 */
export function NiaHost({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const toggle = useCallback((from: HTMLElement) => { opener.current = from; setOpen((value) => !value); }, []);
  const close = useCallback(() => { setOpen(false); opener.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    const onPress = (event: PointerEvent) => {
      const at = event.target as Node;
      if (!panel.current?.contains(at) && !opener.current?.contains(at)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onPress); };
  }, [open, close]);

  const value = useMemo(() => ({ enabled, open, toggle }), [enabled, open, toggle]);
  return (
    <Context.Provider value={value}>
      {children}
      {open && (
        <div ref={panel} tabIndex={-1} role="dialog" aria-label="Chat with Nia" data-keyboard-managed className="nia-panel fixed z-[70] overflow-hidden rounded-2xl bg-[#07090f] shadow-[0_18px_48px_rgba(7,9,15,0.35)] ring-1 ring-white/15 outline-none">
          <NiaChat variant="panel" onClose={close} />
        </div>
      )}
    </Context.Provider>
  );
}

/** The owner's choice for now (1 January 2027): the icon is shown and does nothing. `true` makes it open the panel again. */
const NIA_OPENS: boolean = false;

/** Nia's icon for a top bar. `className` is the bar's own icon style, so it sits with its neighbours. */
export function NiaButton({ className, size = 22 }: { className: string; size?: number }) {
  const { enabled, open, toggle } = useContext(Context);
  const pathname = usePathname();
  if (!enabled || pathname === '/nia') return null;
  const icon = (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(45 12 12)" />
      <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-45 12 12)" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
  // A picture, not a button: nothing to press, focus or announce, and no hover or pressed look.
  if (!NIA_OPENS) return <span aria-hidden data-testid="nia-icon" className={`${className} pointer-events-none`}>{icon}</span>;
  return (
    <button type="button" onClick={(event) => toggle(event.currentTarget)} aria-label={open ? 'Close Nia' : 'Ask Nia, the Enhakkore assistant'} aria-expanded={open} aria-haspopup="dialog" title="Ask Nia" data-testid="nia-button" className={className}>{icon}</button>
  );
}
