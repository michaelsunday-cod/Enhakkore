'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BrandMark } from '@/components/brand/BrandMark';
import { INTRO_SEEN_KEY, INTRO_TOTAL_MS, introAfterRebuild, introAllowed, type IntroDecision } from '@/lib/brandIntro';

/**
 * Decides before the first paint whether the intro plays: once per browser session, never in the control
 * centre, never with reduced motion. The decision is also kept on `window`, because React wipes the <html>
 * attribute if it ever rebuilds the page after a hydration failure.
 */
const DECIDE = `(function(){var p=false;try{var d=document.documentElement;if(sessionStorage.getItem('${INTRO_SEEN_KEY}')||location.pathname.indexOf('/admin')===0||matchMedia('(prefers-reduced-motion: reduce)').matches){d.setAttribute('data-intro','off')}else{sessionStorage.setItem('${INTRO_SEEN_KEY}','1');p=true}}catch(e){}window.__enhIntro={play:p,at:performance.now()}})();`;

declare global {
  interface Window { __enhIntro?: IntroDecision }
}

function environment() {
  return {
    decision: window.__enhIntro,
    attribute: document.documentElement.getAttribute('data-intro'),
    pathname: location.pathname,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

const noSubscription = () => () => {};

const WORD = 'Enhakkore';

/**
 * The opening animation: the shade tree opens, two people walk in, the third hops up under it,
 * the name rises letter by letter, and it all fades into the page. About 1.8 seconds; a tap
 * skips it. The animation is CSS, so it finishes even before scripts load.
 */
export function BrandIntro() {
  // True only while React adopts the server's HTML. When it instead builds this in the browser (its recovery
  // after a hydration failure), the intro has already been on screen, so it must not start over.
  const hydrating = useSyncExternalStore(noSubscription, () => false, () => true);
  const [rebuild] = useState(() => (hydrating ? null : introAfterRebuild(environment(), performance.now())));
  const [gone, setGone] = useState(rebuild === 'none');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rebuild === 'fade') { const t = setTimeout(() => setGone(true), 260); return () => clearTimeout(t); }
    if (rebuild === 'none') return;
    if (!introAllowed(environment())) { setGone(true); return; }
    const t = setTimeout(() => setGone(true), INTRO_TOTAL_MS);
    return () => clearTimeout(t);
  }, [rebuild]);
  const skip = () => {
    ref.current?.classList.add('is-skipped');
    setTimeout(() => setGone(true), 260);
  };
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: DECIDE }} />
      {!gone && (
        <div ref={ref} className={rebuild === 'fade' ? 'enh-intro is-skipped' : 'enh-intro'} onClick={skip} role="presentation" aria-hidden>
          <div className="enh-intro-stage">
            <BrandMark play size={125} />
            <div className="enh-intro-word">
              {WORD.split('').map((ch, i) => (
                <span key={i} style={{ animationDelay: `${0.55 + i * 0.03}s` }}>{ch}</span>
              ))}
            </div>
          </div>
          <span className="enh-intro-skip">Tap to skip</span>
        </div>
      )}
    </>
  );
}
