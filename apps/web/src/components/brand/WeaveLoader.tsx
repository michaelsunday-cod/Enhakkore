'use client';

import { MARK_VIEWBOX, weaveLoop, weaveSpin } from '@enhakkore/shared';
import { useEffect, useRef } from 'react';

const STILL = weaveLoop([0, 1, 0]);

/** Loading: the logo's threads loosen, circle and weave back (the same movement as the app). It takes the words' colour; with Reduce Motion it stands still and fades gently. */
export function WeaveLoader({ size = 20, className = '' }: { size?: number; className?: string }) {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const start = performance.now();
    const draw = (now: number) => {
      path.current?.setAttribute('d', weaveLoop(weaveSpin(Math.max(0, now - start))));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} fill="currentColor" className={`weave-load ${className}`} aria-hidden>
      <path ref={path} d={STILL} />
    </svg>
  );
}
