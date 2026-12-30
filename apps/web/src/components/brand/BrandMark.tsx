import { MARK_CANOPY, MARK_PEOPLE, MARK_VIEWBOX } from '@enhakkore/shared';

/**
 * The Enhakkore mark, the meeting tree: people gathered under one shade tree and one more
 * stepping in. One colour, the words' own. The shape is shared with the app (packages/shared/src/brand).
 * `play`: the tree opens, two people walk in and the third hops up, once (.mark-play in globals.css).
 */
export function BrandMark({ size = 32, play = false, className = '' }: { size?: number; play?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} fill="currentColor" className={`${play ? 'mark-play' : ''} ${className}`} aria-hidden>
      <path className="mark-tree" d={MARK_CANOPY} />
      {MARK_PEOPLE.map((p) => <circle key={p.id} className={`mark-${p.id}`} cx={p.cx} cy={p.cy} r={p.r} />)}
    </svg>
  );
}
