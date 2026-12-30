'use client';

import { WELCOME_REST_MS, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SEATS, WELCOME_SPIN_MS, WELCOME_ZOOM, welcomeTurn } from '@enhakkore/shared';
import Image from 'next/image';
import { useEffect, useState } from 'react';

/** Every bubble is drawn at its forward size and shrunk at rest, so it stays smooth when it comes forward. */
const FULL = WELCOME_ZOOM.size;

export interface WelcomeStep { step: number; opening: boolean; next: () => void }

/**
 * Whose turn it is. Bubbles come forward one after another by themselves; a tap brings the next one
 * forward and hands it over, so from then on they only move when tapped. With reduced motion the
 * first is forward and it stands still until tapped.
 */
export function useWelcomeSteps(): WelcomeStep {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    // Two frames, so the browser has drawn the closed cluster before it spins open.
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setOpen(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  useEffect(() => {
    if (held) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setStep(1); return; }
    const next = setTimeout(() => setStep((n) => n + 1), welcomeTurn(step).zoomed ? WELCOME_SCENE_MS : step === 0 ? WELCOME_SPIN_MS + 300 : WELCOME_REST_MS);
    return () => clearTimeout(next);
  }, [step, held]);
  return { step, opening: !open, next: () => { setHeld(true); setStep((n) => (welcomeTurn(n).zoomed ? n + 2 : n + 1)); } };
}

/** One blurred day out behind everything, the same for every bubble. */
export function WelcomeGround() {
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden">
      {/* A small file made for this. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/welcome/ground.webp" alt="" decoding="async" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
      {/* Skip and the first line stay readable over a bright sky. */}
      <div className="absolute inset-0 bg-[linear-gradient(rgb(10_10_10/.58),rgb(10_10_10/.5)_25%,rgb(10_10_10/.15)_45%,transparent)]" />
    </div>
  );
}

/**
 * Five soft glass bubbles, each with its own day out, always in the same places. In turn each comes
 * forward, says on the glass what it shows, and goes back before the next one.
 */
export function WelcomeRing({ step, opening, next }: WelcomeStep) {
  const turn = welcomeTurn(step);
  return (
    <div className="flex w-full flex-col items-center">
      <button
        type="button"
        onClick={next}
        aria-label={`Things to do on Enhakkore: ${WELCOME_SCENES.map((s) => s.label).join(', ')}`}
        className="relative aspect-square w-[min(92vw,50svh,25rem)] rounded-3xl [container-type:inline-size]"
      >
        <span aria-hidden className={`welcome-cluster absolute inset-0 ${opening ? 'is-closed' : ''}`}>
          {WELCOME_SCENES.map((s, i) => {
            const mine = i === turn.index;
            const forward = mine && turn.zoomed;
            const at = forward ? WELCOME_ZOOM : WELCOME_SEATS[s.id];
            return (
              <span
                key={s.id}
                className="welcome-seat absolute left-0 top-0"
                style={{ width: `${FULL * 100}cqw`, height: `${FULL * 100}cqw`, zIndex: mine ? 2 : 1, opacity: turn.zoomed && !forward ? 0.45 : 1, transform: `translate(${(at.x - FULL / 2) * 100}cqw, ${(at.y - FULL / 2) * 100}cqw) scale(${at.size / FULL})` }}
              >
                <span className="welcome-upright block h-full w-full">
                  {/* The glass, the light on it and the softened faces are in the picture itself. */}
                  <Image src={`/welcome/${s.id}.webp`} alt="" width={480} height={480} loading="eager" sizes="(max-width: 430px) 78vw, 336px" className="welcome-bubble h-full w-full object-cover" style={{ animationDelay: `${i * -0.9}s` }} />
                </span>
                <span className={`welcome-words absolute inset-0 flex flex-col items-center justify-end overflow-hidden rounded-full bg-[linear-gradient(transparent_38%,rgb(10_10_10/.78)_72%)] px-[14%] pb-[15%] text-center ${forward ? 'is-shown' : ''}`}>
                  <span className="block text-[clamp(1.25rem,7.4cqw,1.875rem)] font-bold leading-tight tracking-[-0.02em] text-white">{s.label}</span>
                  <span className="mt-1 block text-balance text-[clamp(0.875rem,4.1cqw,1.0625rem)] leading-snug text-white">{s.text}</span>
                </span>
              </span>
            );
          })}
        </span>
      </button>
      <span aria-hidden className="mt-4 flex gap-1.5">
        {WELCOME_SCENES.map((s, i) => <span key={s.id} className={`h-1.5 rounded-full transition-all ${i === turn.index ? 'w-[18px] bg-[var(--brand-on-ground)]' : 'w-1.5 bg-white/35'}`} />)}
      </span>
    </div>
  );
}
