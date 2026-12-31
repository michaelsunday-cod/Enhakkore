import { MARK_THREADS, MARK_VIEWBOX, WEAVE_LINES } from '@enhakkore/shared';

/**
 * The Enhakkore mark, the Weave: three identical threads going over and under each other. One
 * colour, the words' own. The shape is shared with the app (packages/shared/src/brand).
 */
export function BrandMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} fill="currentColor" className={className} aria-hidden>
      {MARK_THREADS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/**
 * The mark weaving itself, once: three fine lines grow, weave over and under each other and thicken in one
 * slow turn (.weave-in in globals.css). Only for the brand's black ground: where a thread goes over another it
 * lays down a thin edge of that black. All CSS, so it also runs before any script has loaded.
 */
export function WeavingMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} fill="none" stroke="currentColor" className={`weave-in ${className}`} aria-hidden>
      <g>
        {WEAVE_LINES.map((d) => <path key={d} className="weave-line" pathLength={100} d={d} />)}
        {WEAVE_LINES.map((d) => (
          <g key={d}>
            <path className="weave-gap" pathLength={100} d={d} />
            <path className="weave-over" pathLength={100} d={d} />
          </g>
        ))}
      </g>
    </svg>
  );
}
