'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { VoteKind } from '@enhakkore/shared';
import { Finish } from '@/components/ui/Finish';
import { Sheet } from '@/components/ui/canvas';
import { api, ApiError } from '@/lib/api';
import { readCache, writeCache } from '@/lib/cache';
import { useSession } from '@/lib/session';
import { forgetChoices, keepChoices, keptChoices } from '@/lib/voteChoices';
import type { CampaignData } from './VotingCampaign';
import { PHASE_LABEL, PHASE_STYLE } from './VotingDiscovery';
import { Face, InviteToVote, MAIN, Note, QUIET, ReportVote, Results, Ring, Send, Steps, VoteArt, failure, groupsOf, voteTime, type VoteOption } from './parts';

const WORDS: Record<VoteKind, { one: string; many: string; send: string }> = {
  LEADERSHIP: { one: 'Role', many: 'roles', send: 'Send my votes' },
  AWARD: { one: 'Category', many: 'categories', send: 'Send my votes' },
  QUESTION: { one: 'Question', many: 'questions', send: 'Vote' },
};

/**
 * A vote made by a member: one role, category or question at a time, a check, then every choice is sent together.
 * Visitors read everything and choose, then sign in; their choices wait on this device and nothing is sent until
 * they press the button themselves.
 */
export function MemberVote({ slug, initial }: { slug: string; initial: CampaignData }) {
  const { status, user } = useSession();
  const member = status === 'authenticated';
  const cacheKey = `voting-c:${slug}:${user?.id ?? 'anon'}`;
  const [data, setData] = useState(initial);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [at, setAt] = useState(0);
  const [changing, setChanging] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [online, setOnline] = useState(true);
  const [about, setAbout] = useState<VoteOption | null>(null);
  const [sheet, setSheet] = useState<'invite' | 'menu' | null>(null);
  const [report, setReport] = useState<{ type: 'VOTE' | 'VOTE_CANDIDATE'; id: string; name: string } | null>(null);

  const load = () => api.get<CampaignData>(`/voting/${slug}`).then((r) => { setData(r); writeCache(cacheKey, r); return r; });
  useEffect(() => {
    if (status === 'loading') return;
    const seen = member ? readCache<CampaignData>(cacheKey) : null;
    if (seen) setData(seen);
    const kept = keptChoices(slug);
    if (kept) setPick(kept);
    void load().then((r) => {
      if (!kept) return;
      // A name that left the vote since then has to be chosen again.
      const here = new Set(r.candidates.map((x) => x.id));
      const still = Object.fromEntries(Object.entries(kept).filter(([, id]) => here.has(id)));
      setPick(still);
      if (Object.keys(still).length && member) { setWaiting(true); if (r.viewer?.votedFor.length) setChanging(true); setAt(groupsOf(r.candidates).length > 1 ? groupsOf(r.candidates).length : 0); }
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, status, cacheKey]);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener('online', on); window.addEventListener('offline', on);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, []);

  const c = data.campaign;
  const kind = c.kind ?? 'QUESTION';
  const w = WORDS[kind];
  const options = data.candidates as VoteOption[];
  const groups = useMemo(() => groupsOf(options), [options]);
  const viewer = data.viewer;
  const mine = viewer?.votedFor ?? [];
  const voted = mine.length > 0;
  const voided = (viewer?.cancelled ?? []).length > 0;
  const open = c.phase === 'OPEN' && !c.cancelled;
  const choosing = open && !voided && (!voted || changing) && !(viewer && !viewer.eligible);
  const many = groups.length > 1;
  const checking = many && at >= groups.length;
  const group = groups[Math.min(at, groups.length - 1)];
  const chosen = Object.values(pick).filter(Boolean);
  const nameOf = (id?: string) => options.find((o) => o.id === id)?.name;

  const choose = (name: string, id: string) => { const next = { ...pick, [name]: id }; setPick(next); setError(''); if (!member) keepChoices(slug, next); };
  const change = () => { setPick(Object.fromEntries(options.filter((o) => mine.includes(o.id)).map((o) => [o.category ?? '', o.id]))); setChanging(true); setAt(0); setError(''); };
  const signIn = (join?: boolean) => { keepChoices(slug, pick); window.location.href = `${join ? '/join' : '/signin'}?next=${encodeURIComponent(`/voting/${slug}`)}`; };
  const send = async () => {
    setBusy(true); setError('');
    const done = () => { forgetChoices(slug); setSent(true); setChanging(false); setWaiting(false); setAt(0); };
    try {
      const r = await api.put<{ choices: string[] }>(`/voting/${slug}/ballot`, { choices: chosen });
      const next = { ...data, viewer: { ...(data.viewer ?? { eligible: true, problem: null, remaining: null }), votedFor: r.choices, votesCast: r.choices.length } as CampaignData['viewer'] };
      setData(next); writeCache(cacheKey, next);
      done();
      void load().catch(() => undefined);
    } catch (e) {
      const now = await load().catch(() => null);
      // Only the answer was lost on the way back: the vote itself is saved.
      const lost = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
      if (lost && chosen.length && chosen.every((id) => now?.viewer?.votedFor.includes(id))) done();
      else setError(failure(e, 'Your vote was not sent. Your choices are still here. Check your connection and try again.'));
    } finally { setBusy(false); }
  };

  const optionRow = (o: VoteOption, i: number) => {
    const on = pick[group!.name] === o.id;
    return (
      <div key={o.id} className={`flex items-center gap-1 rounded-2xl border bg-white pr-1 transition ${on ? 'border-[#0b0e16] shadow-[inset_0_0_0_1px_#0b0e16]' : 'border-[#e9e4da]'}`}>
        <button type="button" role="radio" aria-checked={on} onClick={() => choose(group!.name, o.id)} data-testid="vote-option" className="flex min-h-[4.75rem] min-w-0 flex-1 items-center gap-3.5 px-4 py-3 text-left">
          {kind !== 'QUESTION' && <Face name={o.name} photo={o.photo} at={i} />}
          <span className="min-w-0 flex-1"><span className="block break-words text-[1.02rem] font-bold">{o.name}</span>{o.bio && <span className="line-clamp-2 text-[0.85rem] leading-snug text-[#5d6474]">{o.bio}</span>}</span>
          <Ring on={on} />
        </button>
        <button type="button" onClick={() => setAbout(o)} aria-label={`More about ${o.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#5d6474]"><Dots /></button>
      </div>
    );
  };

  const sendOrJoin = !online ? <Note role="status">You are offline. You can vote when your connection is back.</Note>
    : member ? <Send busy={busy} onClick={send} disabled={!chosen.length} className={`${MAIN} w-full`} data-testid="vote-send">{chosen.length ? (!many ? `Vote for ${nameOf(chosen[0])}` : w.send) : 'Choose one'}</Send>
    : <div className="grid gap-3" data-testid="vote-join"><p className="text-[0.92rem] text-[#232838]">You need an account for your vote to count. Your choices stay on this phone or computer while you join.</p><div className="grid grid-cols-2 gap-2"><button type="button" className={MAIN} disabled={!chosen.length} onClick={() => signIn(true)}>Join</button><button type="button" className={QUIET} disabled={!chosen.length} onClick={() => signIn()}>Sign in</button></div></div>;

  return (
    <div data-testid="member-vote" className="text-[#111521]">
      <div className="mx-auto h-[15rem] w-full overflow-hidden bg-[#111521] sm:h-[24rem] sm:max-w-2xl"><VoteArt kind={kind} cover={c.coverImage} /></div>
      <div className="relative mx-auto -mt-6 min-h-[50svh] max-w-2xl rounded-t-3xl bg-white px-4 pb-28 pt-5 sm:px-8">
        <div className="flex items-center gap-2">
          <span data-testid="voting-phase" className={`rounded-full px-3 py-1 text-xs font-bold ${c.cancelled ? 'bg-[#fdf0ee] text-[#b42318]' : PHASE_STYLE[c.phase]}`}>{c.cancelled ? 'Cancelled' : PHASE_LABEL[c.phase]}</span>
          <span className="flex-1" />
          {!c.cancelled && c.phase !== 'CLOSED' && <button type="button" onClick={() => setSheet('invite')} className="inline-flex min-h-10 items-center rounded-full border border-[#d8d0c2] px-4 text-[0.88rem] font-semibold" data-testid="vote-invite">Invite</button>}
          <button type="button" aria-label="More" onClick={() => setSheet('menu')} className="grid h-11 w-11 place-items-center rounded-full" data-testid="vote-menu"><Dots /></button>
        </div>
        <h1 className="mt-3 break-words text-[1.6rem] font-extrabold leading-tight tracking-tight">{c.title}</h1>
        <p className="mt-1 text-[0.9rem] text-[#5d6474]">By {c.organiserName}. {c.cancelled ? '' : c.phase === 'UPCOMING' ? `Opens ${voteTime(c.opensAt)}.` : c.phase === 'CLOSED' ? `Closed ${voteTime(c.closesAt)}.` : `Closes ${voteTime(c.closesAt)}.`}</p>
        {c.description && <p className="mt-3 whitespace-pre-line break-words text-[0.95rem] leading-relaxed text-[#232838]">{c.description}</p>}

        <div className="mt-6 grid gap-5">
          {c.cancelled && <Note>This vote was cancelled by its creator.</Note>}
          {!c.cancelled && c.phase === 'PAUSED' && <Note>Voting is paused. Your vote is safe if you have already voted.</Note>}
          {open && viewer && !viewer.eligible && <Note>{viewer.problem}</Note>}
          {open && voided && <Note>Your vote was cancelled by our team, so you cannot vote again here.</Note>}

          {sent && open && !choosing && <Finish outcome="done" testId="vote-done" title={many ? 'Your votes are in' : 'Your vote is in'} body={`You can change ${many ? 'them' : 'it'} until ${voteTime(c.closesAt)}. We will tell you when the results are ready.`} />}

          {choosing && group && !checking && (
            <section>
              {many && <><Steps at={at} of={groups.length + 1} label={`${w.one} ${at + 1} of ${groups.length}`} /><p className="mt-3 text-[0.85rem] text-[#5d6474]">{w.one} {at + 1} of {groups.length}</p></>}
              {group.name && <h2 className="text-[1.35rem] font-extrabold">{group.name}</h2>}
              <div role="radiogroup" aria-label={group.name || c.title} className="mt-3 grid gap-2.5">{group.options.map(optionRow)}</div>
              <div className="mt-4">
                {many ? <div className="grid grid-cols-2 gap-2"><button type="button" className={QUIET} onClick={() => { const { [group.name]: _, ...rest } = pick; setPick(rest); setAt(at + 1); }} data-testid="vote-skip">Skip</button><button type="button" className={MAIN} disabled={!pick[group.name]} onClick={() => setAt(at + 1)} data-testid="vote-next">Next</button></div> : sendOrJoin}
              </div>
              {many && at > 0 && <button type="button" onClick={() => setAt(at - 1)} className="mt-2 min-h-11 text-[0.9rem] font-semibold underline">Back to {groups[at - 1]!.name}</button>}
            </section>
          )}
          {choosing && checking && (
            <section data-testid="vote-check">
              <Steps at={groups.length} of={groups.length + 1} label="Check your votes" />
              <h2 className="mt-4 text-[1.35rem] font-extrabold">Check your votes</h2>
              <ul className="mt-2 divide-y divide-[#f4efe6] rounded-2xl border border-[#e9e4da]">
                {groups.map((g, i) => <li key={g.name}><button type="button" onClick={() => setAt(i)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left"><span className="min-w-0 flex-1"><span className="block text-[0.8rem] text-[#5d6474]">{g.name}</span><span className="block break-words text-[1rem] font-bold">{nameOf(pick[g.name]) ?? (voted && options.some((o) => (o.category ?? '') === g.name && mine.includes(o.id)) ? 'Stays as it was' : 'No vote')}</span></span><span className="text-[0.88rem] font-semibold text-[#5d6474] underline">Change</span></button></li>)}
              </ul>
              <div className="mt-4">{sendOrJoin}</div>
            </section>
          )}
          {choosing && waiting && <Note role="status" data-testid="vote-waiting">Not sent yet. Check your {many ? 'choices' : 'choice'}, then press {many ? w.send : 'Vote'}.</Note>}
          {error && <Note tone="bad" role="alert" data-testid="vote-error">{error}</Note>}
          {open && changing && <button type="button" onClick={() => { setChanging(false); setWaiting(false); setError(''); forgetChoices(slug); }} className="min-h-11 justify-self-start text-[0.9rem] font-semibold underline">Keep my vote as it is</button>}

          {open && voted && !changing && (
            <section data-testid="vote-mine">
              <ul className="divide-y divide-[#f4efe6] rounded-2xl border border-[#e9e4da]">{groups.map((g) => { const o = g.options.find((x) => mine.includes(x.id)); return <li key={g.name} className="px-4 py-3"><span className="block text-[0.8rem] text-[#5d6474]">{g.name || 'You voted for'}</span><span className="block break-words text-[1rem] font-bold">{o?.name ?? 'No vote'}</span></li>; })}</ul>
              <button type="button" className={`${QUIET} mt-3 w-full`} onClick={change} data-testid="vote-change">Change {many ? 'my votes' : 'my vote'}</button>
            </section>
          )}

          {!choosing && !(open && voted) && !c.cancelled && data.results.state === 'HIDDEN' && (
            <section className="grid gap-6">{groups.map((g) => <div key={g.name}>{g.name && <h2 className="text-[1.1rem] font-bold">{g.name}</h2>}<ul>{g.options.map((o, i) => <li key={o.id}><button type="button" onClick={() => setAbout(o)} className="flex min-h-16 w-full items-center gap-3 border-b border-[#f4efe6] py-2.5 text-left">{kind !== 'QUESTION' && <Face name={o.name} photo={o.photo} size={44} at={i} />}<span className="min-w-0"><span className="block break-words font-semibold">{o.name}</span>{o.bio && <span className="block truncate text-[0.85rem] text-[#5d6474]">{o.bio}</span>}</span></button></li>)}</ul></div>)}</section>
          )}
          {data.results.state !== 'HIDDEN' && (data.results.state === 'FINAL' || !choosing || voted) && (
            <section><h2 className="mb-3 text-[1.25rem] font-extrabold">{data.results.state === 'FINAL' ? 'Results' : 'Votes so far'}</h2><Results kind={kind} options={options} counts={data.results.counts} final={data.results.state === 'FINAL'} mine={mine} /></section>
          )}

          <div className="grid gap-2 border-t border-[#f4efe6] pt-5 text-[0.82rem] leading-relaxed text-[#5d6474]">
            {c.phase !== 'CLOSED' && !c.cancelled && <p data-testid="voting-rule">{c.rules}</p>}
            {c.privacyNote && c.phase !== 'CLOSED' && !c.cancelled && <p data-testid="vote-privacy">{c.privacyNote}</p>}
            <p>{c.disclaimer}</p>
          </div>
        </div>
      </div>

      {about && (
        <Sheet title={about.name} onClose={() => setAbout(null)}>
          <div className="grid gap-4">
            {kind !== 'QUESTION' && <div className="flex items-center gap-4"><Face name={about.name} photo={about.photo} size={80} at={options.indexOf(about)} />{about.category && <span className="text-[0.95rem] text-[#5d6474]">{about.category}</span>}</div>}
            {about.bio && <p className="whitespace-pre-line break-words text-[0.95rem] leading-relaxed">{about.bio}</p>}
            {about.username && <Link href={`/u/${about.username}`} className={QUIET}>See profile</Link>}
            {member && <button type="button" className="min-h-11 justify-self-start text-[0.9rem] font-semibold text-[#b42318]" data-testid="vote-report-name" onClick={() => { setReport({ type: 'VOTE_CANDIDATE', id: about.id, name: about.name }); setAbout(null); }}>Report this {kind === 'QUESTION' ? 'answer' : 'name'}</button>}
          </div>
        </Sheet>
      )}
      {sheet === 'invite' && <InviteToVote id={c.id} slug={slug} title={c.title} member={member} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && (
        <Sheet title="More" onClose={() => setSheet(null)}>
          <div className="grid">
            {viewer?.isCreator && <Link href={`/voting/mine/${c.id}`} className="flex min-h-14 items-center border-b border-[#f4efe6] font-semibold" data-testid="vote-manage">Manage this vote</Link>}
            <button type="button" className="min-h-14 text-left font-semibold" onClick={() => setSheet('invite')}>Share or copy the link</button>
            {member ? !viewer?.isCreator && <button type="button" className="min-h-14 border-t border-[#f4efe6] text-left font-semibold text-[#b42318]" data-testid="vote-report" onClick={() => { setSheet(null); setReport({ type: 'VOTE', id: c.id, name: c.title }); }}>Report this vote</button>
              : <Link href={`/signin?next=${encodeURIComponent(`/voting/${slug}`)}`} className="flex min-h-14 items-center border-t border-[#f4efe6] font-semibold text-[#b42318]">Sign in to report this vote</Link>}
          </div>
        </Sheet>
      )}
      {report && <ReportVote target={report} onClose={() => setReport(null)} />}
    </div>
  );
}

const Dots = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>;
