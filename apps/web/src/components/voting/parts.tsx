'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { VOTE_ART, VOTE_REPORT_OTHER, VOTE_REPORT_REASONS, voteLeaders, votePercent, type VoteKind } from '@enhakkore/shared';
import { WeaveLoader } from '@/components/brand/WeaveLoader';
import { Sheet, input, textarea } from '@/components/ui/canvas';
import { ApiError, api } from '@/lib/api';

/** Small shared parts of the voting pages. */

export type Phase = 'UPCOMING' | 'OPEN' | 'PAUSED' | 'CLOSED';
export interface VoteOption { id: string; name: string; photo: string | null; bio: string | null; category: string | null; username?: string | null }
export interface MyVote { id: string; slug: string; title: string; kind: VoteKind; status: string; phase: Phase | null; coverImage: string | null; opensAt: string; closesAt: string; results: 'HIDDEN_UNTIL_CLOSE' | 'LIVE' }

export const voteTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const failure = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** The names in the order their creator gave them, by role or category. A question has one group without a name. */
export function groupsOf<T extends { category: string | null }>(options: T[]): { name: string; options: T[] }[] {
  const out: { name: string; options: T[] }[] = [];
  for (const o of options) {
    const name = o.category ?? '';
    const g = out.find((x) => x.name === name);
    if (g) g.options.push(o); else out.push({ name, options: [o] });
  }
  return out;
}

/** The vote's own cover, or the drawing for its kind. `under`: words lie on its lower part, so the speaker, drawn low, is moved up and the face stays clear. */
export function VoteArt({ kind, cover, className = '', under }: { kind: VoteKind | null; cover: string | null; className?: string; under?: boolean }) {
  if (under && !cover && kind === 'LEADERSHIP') return <span className="absolute inset-0 -mt-[26%]"><VoteArt kind={kind} cover={null} /></span>;
  // eslint-disable-next-line @next/next/no-img-element
  if (cover) return <img src={cover} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  return <span aria-hidden className={`block h-full w-full ${className}`} dangerouslySetInnerHTML={{ __html: VOTE_ART[kind ?? 'QUESTION'] }} />;
}

const TONES = ['#7a3fd0', '#c2376b', '#1f7fb0', '#c4581b', '#2b7a4b', '#8a6a12'];
export function Face({ name, photo, size = 52, at = 0 }: { name: string; photo: string | null; size?: number; at?: number }) {
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.38, background: TONES[at % TONES.length] }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span aria-hidden>{[...name.trim()][0]?.toUpperCase()}</span>}
    </span>
  );
}

export const MAIN = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#111521] px-6 text-[0.98rem] font-bold text-white transition active:scale-[0.98] disabled:bg-[#e9e4da] disabled:text-[#5d6474]';
export const QUIET = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#d8d0c2] bg-white px-6 text-[0.95rem] font-semibold text-[#0b0e16] transition active:scale-[0.98]';
export const RED = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#b42318] px-6 text-[0.95rem] font-bold text-white transition active:scale-[0.98] disabled:opacity-60';

export function Send({ busy, children, className = MAIN, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return <button type="button" {...rest} disabled={busy || rest.disabled} aria-busy={busy} className={className}>{busy ? <WeaveLoader size={22} /> : children}</button>;
}

export function Steps({ at, of, label }: { at: number; of: number; label: string }) {
  return <div className="flex gap-1.5" role="img" aria-label={label}>{Array.from({ length: of }, (_, i) => <span key={i} className={`block h-1 flex-1 rounded-full ${i <= at ? 'bg-[#0b0e16]' : 'bg-[#e9e4da]'}`} />)}</div>;
}

export function Ring({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`grid h-[1.65rem] w-[1.65rem] shrink-0 place-items-center rounded-full ${on ? 'bg-[#0b0e16] text-white' : 'border-2 border-[#8d93a1]'}`}>
      {on && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
    </span>
  );
}

export const Note = ({ tone = 'plain', children, ...rest }: { tone?: 'plain' | 'bad'; children: ReactNode } & React.HTMLAttributes<HTMLParagraphElement>) => (
  <p {...rest} className={`rounded-2xl px-4 py-3 text-[0.88rem] leading-relaxed ${tone === 'bad' ? 'bg-[#fdf0ee] font-semibold text-[#b42318]' : 'bg-[#f7f4ee] text-[#232838]'}`}>{children}</p>
);

/** The totals of a vote, a group at a time. "Elected" and "Winner" only when it is final and nobody is level. */
export function Results({ kind, options, counts, final, mine }: { kind: VoteKind; options: VoteOption[]; counts: Record<string, number>; final: boolean; mine?: string[] }) {
  return (
    <div className="grid gap-7" data-testid="vote-results">
      {groupsOf(options).map((g) => {
        const total = g.options.reduce((n, o) => n + (counts[o.id] ?? 0), 0);
        const first = voteLeaders(g.options.map((o) => o.id), counts);
        const rows = g.options.map((o, at) => ({ o, at, n: counts[o.id] ?? 0 })).sort((a, b) => b.n - a.n || a.at - b.at);
        return (
          <section key={g.name}>
            {g.name && <h3 className="text-[1.05rem] font-bold">{g.name}</h3>}
            <p className="text-[0.82rem] text-[#5d6474]">{total === 0 ? 'Nobody voted' : `${total} vote${total === 1 ? '' : 's'}`}{final && first.length > 1 ? '. It is a tie.' : ''}</p>
            <ul className="mt-2 grid gap-3">
              {rows.map(({ o, at, n }) => {
                const won = final && first.length === 1 && first[0] === o.id;
                return (
                  <li key={o.id} className="flex items-center gap-3">
                    {kind !== 'QUESTION' && <Face name={o.name} photo={o.photo} size={won ? 52 : 40} at={at} />}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2"><span className={`min-w-0 break-words ${won ? 'text-[1.05rem] font-bold' : 'text-[0.95rem] font-semibold'}`}>{o.name}</span>{won && <span className="text-[0.82rem] font-bold text-[#1a6340]">{kind === 'LEADERSHIP' ? 'Elected' : kind === 'AWARD' ? 'Winner' : 'Most votes'}</span>}{mine?.includes(o.id) && <span className="text-[0.82rem] text-[#5d6474]">Your vote</span>}</span>
                      <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-[#f4efe6]"><span className={`block h-full rounded-full ${won ? 'bg-[#1a6340]' : 'bg-[#0b0e16]'}`} style={{ width: `${votePercent(n, total)}%` }} /></span>
                    </span>
                    <span className="w-14 shrink-0 text-right"><b className="block text-[0.95rem]">{votePercent(n, total)}%</b><span className="text-[0.75rem] text-[#5d6474]">{n}</span></span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Reports a vote, or one name in it. Nothing changes on the page: our team decides. */
export function ReportVote({ target, onClose }: { target: { type: 'VOTE' | 'VOTE_CANDIDATE'; id: string; name: string }; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<'new' | 'again' | null>(null);
  const send = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.post<{ alreadyReported?: boolean }>('/community/reports', { targetType: target.type, targetId: target.id, reason, details: details.trim() });
      setSent(r.alreadyReported ? 'again' : 'new');
    } catch (e) { setError(failure(e, 'Your report was not sent. Check your connection and try again.')); } finally { setBusy(false); }
  };
  if (sent) return <Sheet title="Report sent" onClose={onClose}><p className="py-2 text-[0.95rem] leading-relaxed" data-testid="vote-report-sent">{sent === 'again' ? 'We already have your report about this. The community team will look into it.' : 'Thank you. The community team will look into it.'}</p></Sheet>;
  return (
    <Sheet title={target.type === 'VOTE' ? 'Report this vote' : `Report ${target.name}`} onClose={onClose}
      footer={<div className="grid grid-cols-2 gap-2"><button type="button" className={QUIET} onClick={onClose}>Cancel</button><Send className={RED} busy={busy} disabled={!reason || (reason === VOTE_REPORT_OTHER && !details.trim())} onClick={send} data-testid="vote-report-send">Send report</Send></div>}>
      <div className="grid gap-3">
        <div role="radiogroup" aria-label="What is wrong?">
          {VOTE_REPORT_REASONS.map((r) => <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)} className="flex min-h-[3.25rem] w-full items-center gap-3 border-b border-[#f4efe6] py-2 text-left text-[0.95rem] font-medium"><span className="flex-1">{r}</span><Ring on={reason === r} /></button>)}
        </div>
        <label className="grid gap-1.5 text-[0.85rem] font-semibold">{reason === VOTE_REPORT_OTHER ? 'What is wrong?' : 'Anything else? (optional)'}<textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} className={textarea} /></label>
        {error && <Note tone="bad" role="alert">{error}</Note>}
      </div>
    </Sheet>
  );
}

/** Finds members by username, with the server's own rules about who can be found. */
export function FindMember({ onPick, skip = [], placeholder = 'Search by username', autoFocus }: { onPick: (m: { username: string; firstName: string; avatarUrl: string | null }) => void; skip?: string[]; placeholder?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ username: string; firstName: string; avatarUrl: string | null }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const needle = q.trim().replace(/^@/, '').toLowerCase();
    setError('');
    if (needle.length < 2) return setFound(null);
    const t = window.setTimeout(() => {
      api.get<{ items: { username: string; firstName: string; avatarUrl: string | null }[] }>(`/community/usernames?q=${encodeURIComponent(needle)}`).then((r) => setFound(r.items)).catch((e) => { setFound(null); setError(failure(e, 'The search did not work. Check your connection.')); });
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);
  const rows = found?.filter((f) => !skip.includes(f.username));
  return (
    <div>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
      <input value={q} onChange={(e) => setQ(e.target.value)} className={input} placeholder={placeholder} aria-label={placeholder} autoCapitalize="none" autoCorrect="off" autoFocus={autoFocus} data-testid="vote-find" />
      {error && <p className="mt-2 text-[0.85rem] font-semibold text-[#b42318]">{error}</p>}
      {rows && rows.length === 0 && <p className="mt-2 text-[0.85rem] text-[#5d6474]">Nobody found with that username.</p>}
      {rows?.map((f, i) => (
        <button key={f.username} type="button" onClick={() => { onPick(f); setQ(''); setFound(null); }} className="flex min-h-14 w-full items-center gap-3 border-b border-[#f4efe6] py-2 text-left">
          <Face name={f.firstName} photo={f.avatarUrl} size={40} at={i} /><span className="min-w-0"><span className="block truncate text-[0.95rem] font-semibold">{f.firstName}</span><span className="block truncate text-[0.82rem] text-[#5d6474]">{f.username}</span></span>
        </button>
      ))}
    </div>
  );
}

/** Invites members by username, or shares the plain link. The link holds no code and gives no special access. */
export function InviteToVote({ id, slug, title, member, onClose }: { id: string; slug: string; title: string; member: boolean; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const url = typeof window === 'undefined' ? '' : `${window.location.origin}/voting/${slug}`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setSaid({ bad: true, text: `Copy this address: ${url}` }); } };
  const send = async () => {
    setBusy(true); setSaid(null);
    try {
      const r = await api.post<{ sent: number; notFound: string[] }>('/community/invites', { subjectType: 'VOTE', subjectId: id, usernames: chosen });
      setSaid({ bad: !r.sent, text: `${r.sent ? `Invitation sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.` : 'No invitation was sent.'}${r.notFound.length ? ` Not found: ${r.notFound.join(', ')}.` : ''}` });
      setChosen([]);
    } catch (e) { setSaid({ bad: true, text: failure(e, 'The invitations were not sent. Check your connection and try again.') }); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Invite people" onClose={onClose} footer={chosen.length ? <Send busy={busy} onClick={send} className={`${MAIN} w-full`} data-testid="vote-invite-send">Send to {chosen.length}</Send> : undefined}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={QUIET} onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
          <button type="button" className={QUIET} onClick={() => { if (navigator.share) void navigator.share({ title, url }).catch(() => undefined); else void copy(); }}>Share</button>
        </div>
        {member ? (
          <>
            {chosen.length > 0 && <div className="flex flex-wrap gap-1.5">{chosen.map((u) => <button key={u} type="button" onClick={() => setChosen(chosen.filter((x) => x !== u))} aria-label={`Remove ${u}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#f4efe6] px-3.5 text-[0.85rem] font-semibold">{u}<span aria-hidden>✕</span></button>)}</div>}
            {chosen.length < 20 && <FindMember skip={chosen} onPick={(m) => setChosen([...chosen, m.username])} />}
          </>
        ) : <p className="text-[0.9rem] text-[#5d6474]"><Link href={`/signin?next=${encodeURIComponent(`/voting/${slug}`)}`} className="font-semibold text-[#0b0e16] underline">Sign in</Link> to invite members by username.</p>}
        {said && <Note tone={said.bad ? 'bad' : 'plain'} role="status">{said.text}</Note>}
      </div>
    </Sheet>
  );
}
