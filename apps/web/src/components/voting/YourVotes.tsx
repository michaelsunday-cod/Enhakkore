'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { NiaButton } from '@/components/nia/NiaHost';
import { BackLink } from '@/components/ui/BackLink';
import { askConfirm } from '@/components/ui/AskSheet';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { InviteToVote, MAIN, Note, QUIET, Results, VoteArt, failure, voteTime, type MyVote } from './parts';
import { Frame, type VoteDetail } from './VoteMaker';

const stateOf = (v: MyVote) => (v.status === 'DRAFT' ? 'Draft' : v.status === 'CANCELLED' ? 'Cancelled' : { UPCOMING: `Opens ${voteTime(v.opensAt)}`, OPEN: `Open until ${voteTime(v.closesAt)}`, PAUSED: 'Paused by our team', CLOSED: `Closed ${voteTime(v.closesAt)}` }[v.phase ?? 'CLOSED']);

function useMembersOnly(next: string) {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => { if (status === 'anonymous') router.replace(`/signin?next=${encodeURIComponent(next)}`); }, [status, router, next]);
  return status === 'authenticated';
}
const Top = ({ title, back }: { title: string; back: string }) => <div className="mb-4 flex items-center gap-2"><BackLink fallback={back} className="-ml-2 grid h-11 w-11 place-items-center rounded-full hover:bg-[#f4efe6]"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg></BackLink><h1 className="min-w-0 flex-1 text-[1.15rem] font-bold">{title}</h1><NiaButton className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-[#f4efe6]" /></div>;

/** The votes this member made: drafts to finish, and votes to look after. */
export function YourVotes() {
  const ok = useMembersOnly('/voting/mine');
  const [items, setItems] = useState<MyVote[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); void api.get<{ items: MyVote[] }>('/voting/mine').then((r) => setItems(r.items)).catch((e) => setError(failure(e, 'Your votes did not load. Check your connection and try again.'))); }, []);
  useEffect(() => { if (ok) load(); }, [ok, load]);
  return (
    <Frame>
      <Top title="Your votes" back="/?tab=events&view=voting" />
      {error ? <div className="grid gap-3"><Note tone="bad" role="alert">{error}</Note><button type="button" className={QUIET} onClick={load}>Try again</button></div>
        : !items ? <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-[#f4efe6]" />)}</div>
        : items.length === 0 ? <div className="grid justify-items-center gap-4 py-10 text-center"><p className="text-[#5d6474]">You have not made a vote yet.</p><Link href="/voting/new" className={MAIN}>New vote</Link></div>
        : <ul className="divide-y divide-[#f4efe6]" data-testid="your-votes">{items.map((v) => <li key={v.id}><Link href={v.status === 'DRAFT' ? `/voting/new?id=${v.id}` : `/voting/mine/${v.id}`} className="flex items-center gap-4 py-3"><span className="h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden rounded-2xl"><VoteArt kind={v.kind} cover={v.coverImage} /></span><span className="min-w-0 flex-1"><b className="line-clamp-2 break-words text-[1.02rem]">{v.title}</b><span className="block text-[0.85rem] text-[#5d6474]">{stateOf(v)}</span></span><span className="text-[0.88rem] font-semibold underline">{v.status === 'DRAFT' ? 'Continue' : 'Open'}</span></Link></li>)}</ul>}
    </Frame>
  );
}

/** One vote, for the member who made it: private totals, invite, change, close or cancel. */
export function ManageVote({ id }: { id: string }) {
  const ok = useMembersOnly(`/voting/mine/${id}`);
  const router = useRouter();
  const [v, setV] = useState<VoteDetail | null>(null);
  const [t, setT] = useState<{ counts: Record<string, number>; voters: number; final: boolean } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(false);
  const load = useCallback(async () => {
    try { const [a, b] = await Promise.all([api.get<VoteDetail>(`/voting/mine/${id}`), api.get<{ counts: Record<string, number>; voters: number; final: boolean }>(`/voting/mine/${id}/results`)]); setV(a); setT(b); setError(''); } catch (e) { setError(failure(e, 'This vote did not load. Check your connection and try again.')); }
  }, [id]);
  useEffect(() => { if (ok) void load(); }, [ok, load]);
  const act = async (ask: string, run: () => Promise<unknown>, after?: () => void) => {
    if (!(await askConfirm(ask))) return;
    setBusy(true); setError('');
    try { await run(); if (after) after(); else await load(); } catch (e) { setError(failure(e, 'That did not work. Nothing has changed. Check your connection and try again.')); } finally { setBusy(false); }
  };
  if (!v) return <Frame><Top title="Manage vote" back="/voting/mine" />{error ? <div className="grid gap-3"><Note tone="bad" role="alert">{error}</Note><button type="button" className={QUIET} onClick={() => void load()}>Try again</button></div> : <div className="h-72 animate-pulse rounded-3xl bg-[#f4efe6]" />}</Frame>;
  const draft = v.status === 'DRAFT';
  const ended = v.status === 'CANCELLED' || v.phase === 'CLOSED';
  const options = v.groups.flatMap((g) => g.options.filter((o) => !o.withdrawn || t?.counts[o.id!]).map((o) => ({ id: o.id!, name: o.name, photo: null, bio: null, category: g.name || null })));
  const red = 'min-h-14 w-full text-left font-semibold text-[#b42318] disabled:opacity-50';
  return (
    <Frame>
      <Top title="Manage vote" back="/voting/mine" />
      <div className="grid gap-5" data-testid="manage-vote">
        <div className="relative h-48 overflow-hidden rounded-[20px] text-white"><VoteArt kind={v.kind} cover={v.coverImage} under /><span className="absolute inset-0 bg-gradient-to-b from-transparent from-35% to-black/90 to-85%" /><span className="absolute inset-x-[18px] bottom-4"><b className="block break-words text-[1.25rem] leading-tight">{v.title}</b><span className="mt-0.5 block text-[0.88rem]" data-testid="manage-state">{stateOf(v)}</span></span></div>
        {error && <Note tone="bad" role="alert">{error}</Note>}
        {draft ? <Link href={`/voting/new?id=${v.id}`} className={MAIN}>Continue</Link>
          : <div className={`grid gap-2 ${ended ? '' : 'grid-cols-2'}`}>{!ended && <button type="button" className={MAIN} onClick={() => setInvite(true)}>Invite people</button>}<Link href={`/voting/${v.slug}`} className={QUIET}>Open the vote</Link></div>}
        {!draft && t && (
          <section className="rounded-2xl border border-[#e9e4da] p-4" data-testid="manage-totals">
            <h2 className="text-[1.15rem] font-bold">{v.status === 'CANCELLED' ? 'Votes before it was cancelled' : t.final ? 'Results' : 'Votes so far'}</h2>
            <p className="mb-4 text-[0.85rem] text-[#5d6474]">{t.voters} {t.voters === 1 ? 'person' : 'people'} voted.{!t.final && v.results === 'HIDDEN_UNTIL_CLOSE' || v.status === 'CANCELLED' ? ' Only you and our safety team can see this.' : ''} You are never shown who chose whom.</p>
            <Results kind={v.kind} options={options} counts={t.counts} final={t.final && v.status !== 'CANCELLED'} />
          </section>
        )}
        <div className="divide-y divide-[#f4efe6]">
          {!draft && !ended && <Link href={`/voting/new?id=${v.id}`} className="flex min-h-14 items-center font-semibold" data-testid="manage-edit">{v.locked ? 'Change the picture or description' : 'Change the vote'}</Link>}
          {!draft && (v.phase === 'OPEN' || v.phase === 'PAUSED') && v.status !== 'CANCELLED' && <button type="button" disabled={busy} className="min-h-14 w-full text-left font-semibold" data-testid="manage-close" onClick={() => act('Close voting now? This cannot be undone.', () => api.post(`/voting/mine/${v.id}/close`))}>Close voting now</button>}
          {!draft && !ended && <button type="button" disabled={busy} className={red} data-testid="manage-cancel" onClick={() => act('Cancel this vote? It leaves every list, and the people who voted are told. This cannot be undone.', () => api.post(`/voting/mine/${v.id}/cancel`))}>Cancel this vote</button>}
          {draft && <button type="button" disabled={busy} className={red} onClick={() => act('Delete this draft?', () => api.delete(`/voting/mine/${v.id}`), () => router.replace('/voting/mine'))}>Delete draft</button>}
        </div>
      </div>
      {invite && <InviteToVote id={v.id} slug={v.slug} title={v.title} member onClose={() => setInvite(false)} />}
    </Frame>
  );
}
