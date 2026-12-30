'use client';

import { WELCOME_FACES, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SPIN_MS, type FaceShape } from '@enhakkore/shared';
import { useEffect, useState } from 'react';
import { SmartImage } from '@/components/public/SmartImage';

const TURN = 360 / WELCOME_FACES.length;

function Face({ shapes }: { shapes: FaceShape[] }) {
  return (
    <svg viewBox="0 0 80 80" className="block h-full w-full rounded-full">
      {shapes.map((s, i) => s.k === 'circle'
        ? <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.fill} />
        : s.k === 'line'
          ? <path key={i} d={s.d} fill="none" stroke={s.stroke} strokeWidth="2.4" strokeLinecap="round" />
          : <path key={i} d={s.d} fill={s.fill} />)}
    </svg>
  );
}

/**
 * What people do inside Enhakkore, as a ring of six drawn people. It spins open once, then turns
 * a step at a time through sport, going out, travel, games, study and giving back. A tap moves it
 * on and hands it over: from then on it only moves when tapped. With reduced motion it stands
 * still. The people are drawings, never real members; the two photos are Enhakkore's own.
 */
export function WelcomeRing() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const scene = WELCOME_SCENES[step % WELCOME_SCENES.length]!;

  useEffect(() => {
    // Two frames, so the browser has drawn the closed ring before it spins open.
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setOpen(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  useEffect(() => {
    if (held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const next = setTimeout(() => setStep((n) => n + 1), WELCOME_SCENE_MS + (step === 0 ? WELCOME_SPIN_MS * 0.6 : 0));
    return () => clearTimeout(next);
  }, [step, held]);

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => { setHeld(true); setStep((n) => n + 1); }}
        aria-label={`Things to do on Enhakkore: ${WELCOME_SCENES.map((s) => s.label).join(', ')}`}
        className="relative aspect-square w-[min(82vw,37svh,22rem)] rounded-full [container-type:inline-size]"
      >
        <span aria-hidden className="absolute inset-[11.5%] rounded-full border border-white/20" />
        <span aria-hidden className="absolute inset-[29%] overflow-hidden rounded-full bg-white/[0.12]">
          <span key={scene.id} className="welcome-pop absolute inset-0 flex items-center justify-center text-[19cqw] leading-none">
            {scene.photo ? <SmartImage src={`/impact/mkuranga/${scene.photo}.webp`} alt="" fill priority sizes="160px" className="object-cover" /> : scene.emoji}
          </span>
        </span>
        {WELCOME_FACES.map((shapes, i) => {
          const angle = i * TURN + step * TURN - (open ? 0 : 540);
          return (
            <span
              key={i}
              aria-hidden
              className={`welcome-seat absolute left-[39.5%] top-[39.5%] h-[21%] w-[21%] ${step === 0 ? 'is-opening' : ''} ${open ? 'opacity-100' : 'opacity-0'}`}
              style={{ transform: `rotate(${angle}deg) translateY(${open ? -183 : 0}%) rotate(${-angle}deg)` }}
            >
              <Face shapes={shapes} />
              <span key={scene.id} className="welcome-pop absolute -bottom-[6%] -right-[10%] flex h-1/2 w-1/2 items-center justify-center rounded-full bg-[var(--brand-on-ground)] text-[5.4cqw] leading-none">{scene.badges[i]}</span>
            </span>
          );
        })}
      </button>
      <p aria-hidden className="mt-3 text-[1.0625rem] font-semibold text-white">{scene.label}</p>
      <span aria-hidden className="mt-2 flex gap-1.5">
        {WELCOME_SCENES.map((s) => <span key={s.id} className={`h-1.5 rounded-full transition-all ${s.id === scene.id ? 'w-[18px] bg-[var(--brand-on-ground)]' : 'w-1.5 bg-white/35'}`} />)}
      </span>
    </div>
  );
}
