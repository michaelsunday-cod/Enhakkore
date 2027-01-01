/**
 * Nia's sign: crossed rings around a small core, as in the top bar, in the
 * colour of the words around it. Pure SVG and CSS; the points on the rings move
 * faster while Nia is thinking or speaking, and stay still for people who
 * prefer reduced motion.
 */
export function NiaOrb({ size = 56, state = 'idle', className = '' }: { size?: number; state?: 'idle' | 'thinking' | 'speaking'; className?: string }) {
  const speed = state === 'idle' ? 18 : state === 'thinking' ? 4 : 7;
  return (
    <span className={`nia-orb relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }} aria-hidden data-state={state}>
      <svg viewBox="0 0 100 100" width={size} height={size} fill="none" stroke="currentColor" className="block overflow-visible">
        <circle cx="50" cy="50" r="6" fill="currentColor" stroke="none" className={state !== 'idle' ? 'nia-pulse' : ''} />
        {[45, -45].map((angle, index) => (
          <g key={angle} transform={`rotate(${angle} 50 50)`}>
            <ellipse cx="50" cy="50" rx="42" ry="17" strokeWidth={size < 40 ? 7 : 4.5} />
            <circle r={size < 40 ? 6 : 5} fill="currentColor" stroke="none" className="nia-electron" style={{ offsetPath: 'path("M 8 50 a 42 17 0 1 0 84 0 a 42 17 0 1 0 -84 0")', animationDuration: `${speed + index * 2}s`, animationDelay: `${-index * 1.3}s` }} />
          </g>
        ))}
      </svg>
    </span>
  );
}
