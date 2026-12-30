'use client';

import { WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SEATS, WELCOME_SPIN_MS } from '@enhakkore/shared';
import Image from 'next/image';
import { useEffect, useState } from 'react';

const COUNT = WELCOME_SCENES.length;
/** Every picture is drawn at the size of the middle place and shrunk for the others, so it stays sharp when it gets there. */
const FULL = WELCOME_SEATS[0].size;

export interface WelcomeStep { step: number; opening: boolean; next: () => void }

/**
 * Which picture is in the middle. It moves on by itself; a tap moves it on and hands it over, so from
 * then on it only moves when tapped. With reduced motion it stands still until tapped.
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
    if (held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const next = setTimeout(() => setStep((n) => n + 1), WELCOME_SCENE_MS + (step === 0 ? WELCOME_SPIN_MS * 0.6 : 0));
    return () => clearTimeout(next);
  }, [step, held]);
  return { step, opening: !open, next: () => { setHeld(true); setStep((n) => n + 1); } };
}

/** The day of the middle picture, blurred over the whole page and fading into the next one. */
export function WelcomeGround({ step }: { step: number }) {
  const now = step % COUNT;
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden">
      {WELCOME_SCENES.map((s, i) => (
        // Small files made for this; only the first is needed at once.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={s.id} src={`/welcome/${s.id}-wash.webp`} alt="" decoding="async" fetchPriority={i === 0 ? 'high' : 'low'} className={`welcome-wash absolute inset-0 h-full w-full object-cover ${i === now ? 'opacity-100' : 'opacity-0'}`} />
      ))}
      {/* Skip and the first line stay readable over a bright sky. */}
      <div className="absolute inset-0 bg-[linear-gradient(rgb(10_10_10/.58),rgb(10_10_10/.5)_25%,rgb(10_10_10/.15)_45%,transparent)]" />
    </div>
  );
}

/**
 * The stack: six soft glass bubbles with real days out in them, a big one in the middle. It spins open once, then
 * each picture takes its turn in the middle, and the words under it say what it shows.
 */
export function WelcomeRing({ step, opening, next }: WelcomeStep) {
  const scene = WELCOME_SCENES[step % COUNT]!;
  return (
    <div className="flex w-full flex-col items-center">
      <button
        type="button"
        onClick={next}
        aria-label={`Things to do on Enhakkore: ${WELCOME_SCENES.map((s) => s.label).join(', ')}`}
        className="relative aspect-square w-[min(92vw,42svh,25rem)] rounded-3xl [container-type:inline-size]"
      >
        <span aria-hidden className={`welcome-cluster absolute inset-0 ${opening ? 'is-closed' : ''}`}>
          {WELCOME_SCENES.map((s, i) => {
            const place = (((i - step) % COUNT) + COUNT) % COUNT;
            const seat = WELCOME_SEATS[place]!;
            return (
              <span
                key={s.id}
                className="welcome-seat absolute left-0 top-0"
                style={{ width: `${FULL * 100}cqw`, height: `${FULL * 100}cqw`, zIndex: place === 0 ? 2 : 1, transform: `translate(${(seat.x - FULL / 2) * 100}cqw, ${(seat.y - FULL / 2) * 100}cqw) scale(${seat.size / FULL})` }}
              >
                <span className="welcome-upright block h-full w-full">
                  {/* The glass, the light on it and the softened faces are in the picture itself. */}
                  <Image src={`/welcome/${s.id}.webp`} alt="" width={240} height={240} loading="eager" sizes="(max-width: 430px) 42vw, 184px" className="welcome-bubble h-full w-full object-cover" style={{ animationDelay: `${i * -0.9}s` }} />
                </span>
              </span>
            );
          })}
        </span>
      </button>
      <span key={scene.id} aria-hidden className="welcome-words mt-4 block min-h-[4.75rem] text-center">
        <span className="block text-[1.75rem] font-bold leading-tight tracking-[-0.02em] text-white">{scene.label}</span>
        <span className="mt-1 block text-[1.0625rem] leading-snug text-white/85">{scene.text}</span>
      </span>
      <span aria-hidden className="mt-1 flex gap-1.5">
        {WELCOME_SCENES.map((s) => <span key={s.id} className={`h-1.5 rounded-full transition-all ${s.id === scene.id ? 'w-[18px] bg-[var(--brand-on-ground)]' : 'w-1.5 bg-white/35'}`} />)}
      </span>
    </div>
  );
}
