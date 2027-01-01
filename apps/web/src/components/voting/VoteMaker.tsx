'use client';

import { NiaButton } from '@/components/nia/NiaHost';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { VOTE_LIMITS, voteDatesProblem, voteGroupsProblem, type VoteKind } from '@enhakkore/shared';
import { askConfirm, askText } from '@/components/ui/AskSheet';
import { CoverProgress, DayStrip, Field, Sheet, input, pill, shrink, textarea, ymd, pad } from '@/components/ui/canvas';
import { Finish } from '@/components/ui/Finish';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { uploadFile } from '@/lib/upload';
import { Face, FindMember, InviteToVote, MAIN, Note, QUIET, Ring, Send, Steps, VoteArt, failure, voteTime, type MyVote } from './parts';

export interface VoteDetail extends MyVote { about: string; locked: boolean; groups: { name: string; options: { id?: string; name: string; about: string; username: string | null; withdrawn?: boolean }[] }[] }
type Group = { name: string; options: { name: string; about: string; username: string | null }[] };

const KINDS: Record<VoteKind, { title: string; line: string; eg: string; name: string; placeholder: string; group: string; person: string; add: string; rule: string }> = {
  LEADERSHIP: { title: 'Choose leaders', line: 'People stand for a role. Each member votes once for every role.', eg: 'Chair, secretary, treasurer', name: 'Name this election', placeholder: 'For example, Club leaders 2027', group: 'role', person: 'candidate', add: 'Add a candidate', rule: 'One vote for each role' },
  AWARD: { title: 'Give an award', line: 'People are nominated in a category. The one with most votes wins.', eg: 'Best musician, player of the year', name: 'Name these awards', placeholder: 'For example, Player of the year', group: 'category', person: 'nominee', add: 'Add a nominee', rule: 'One vote in each category' },
  QUESTION: { title: 'Ask a question', line: 'Members choose one answer.', eg: 'Where should we hike next?', name: 'What is the question?', placeholder: 'For example, Where should we hike next?', group: 'question', person: 'answer', add: 'Add an answer', rule: 'One vote for each member' },
};
const STEP = ['Kind', 'Name and dates', 'People', 'Rules', 'Check'];
const TIMES = ['08:00', '12:00', '18:00', '20:00'];
const local = (d: string, t: string) => new Date(`${d}T${t}`);
const split = (iso: string) => { const d = new Date(iso); return { d: ymd(d), t: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };
const weekOn = () => { const d = new Date(); d.setDate(d.getDate() + 7); return { d: ymd(d), t: '20:00' }; };

/** New vote, and changing one before anybody votes. Each step is saved as a draft when it is finished, and nothing is public before Publish. */
export function VoteMaker() {
  const router = useRouter();
  const from = useSearchParams().get('id');
  const { status } = useSession();
  const [id, setId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false); // Came from the check page: go back there.
  const [kind, setKind] = useState<VoteKind | null>(null);
  const [f, setF] = useState({ title: '', about: '', cover: '', opens: null as { d: string; t: string } | null, closes: weekOn(), results: 'HIDDEN_UNTIL_CLOSE' as 'HIDDEN_UNTIL_CLOSE' | 'LIVE' });
  const [groups, setGroups] = useState<Group[]>([]);
  const [live, setLive] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(!from);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [when, setWhen] = useState<'opens' | 'closes' | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [upload, setUpload] = useState<{ progress: number; error: string | null } | null>(null);
  const [done, setDone] = useState<MyVote | null>(null);
  const [invite, setInvite] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const k = kind ? KINDS[kind] : null;
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError(''); };

  useEffect(() => { if (status === 'anonymous') router.replace(`/signin?next=${encodeURIComponent(`/voting/new${from ? `?id=${from}` : ''}`)}`); }, [status, router, from]);
  useEffect(() => {
    if (!from || status !== 'authenticated') return;
    api.get<VoteDetail>(`/voting/mine/${from}`).then((v) => {
      setId(v.id); setKind(v.kind); setLive(v.status !== 'DRAFT'); setLocked(v.locked);
      setF({ title: v.title, about: v.about, cover: v.coverImage ?? '', opens: new Date(v.opensAt) > new Date() ? split(v.opensAt) : null, closes: new Date(v.closesAt) > new Date() ? split(v.closesAt) : weekOn(), results: v.results });
      setGroups(v.groups.map((g) => ({ name: g.name, options: g.options.filter((o) => !o.withdrawn).map((o) => ({ name: o.name, about: o.about, username: o.username })) })));
      setStep(v.locked ? 1 : v.status !== 'DRAFT' ? 4 : v.groups.length ? 4 : 1);
      setReady(true);
    }).catch((e) => setError(failure(e, 'This vote did not open. Check your connection and try again.')));
  }, [from, status]);
  useEffect(() => { top.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, [step]);

  const choose = async (next: VoteKind) => {
    if (id && next !== kind) {
      if (!(await askConfirm('Start again? The draft you began is deleted, because its people belong to another kind of vote.'))) return;
      try { await api.delete(`/voting/mine/${id}`); } catch (e) { return setError(failure(e, 'That did not work. Check your connection and try again.')); }
      setId(null); setGroups([]);
    }
    setKind(next);
    if (next === 'QUESTION') setGroups((g) => (g.length ? g : [{ name: '', options: [] }]));
    setStep(1);
  };
  const pickCover = async (picked?: File) => {
    if (!picked) return;
    setUpload({ progress: 0, error: null });
    try {
      const r = await uploadFile('TRIP_IMAGE', await shrink(picked), (p) => setUpload({ progress: p, error: null }));
      if (!r.url) throw new Error('no url');
      set({ cover: r.url }); setUpload(null);
    } catch (e) { setUpload({ progress: 0, error: failure(e, 'The photo did not upload. Check your connection and try again.') }); }
  };

  const opensAt = f.opens ? local(f.opens.d, f.opens.t) : new Date();
  const closesAt = local(f.closes.d, f.closes.t);
  const fail = (e: unknown, words: string) => {
    setError(failure(e, words));
    const at = e instanceof ApiError ? (e.details as { step?: number } | undefined)?.step : undefined;
    if (at) { setBack(true); setStep(at); }
  };
  const save = async () => {
    if (!kind) return;
    setError('');
    if (step === 1 && !locked) {
      if (f.title.trim().length < VOTE_LIMITS.title[0]) return setError(`Write at least ${VOTE_LIMITS.title[0]} letters for the name.`);
      const wrong = voteDatesProblem(opensAt, closesAt);
      if (wrong) return setError(wrong);
    }
    if (step === 2) { const wrong = voteGroupsProblem(kind, groups); if (wrong) return setError(wrong.message); }
    setBusy(true);
    try {
      if (step === 1) {
        const body = { about: f.about, coverImage: f.cover, ...(locked ? {} : { title: f.title.trim(), opensAt: f.opens ? opensAt.toISOString() : null, closesAt: closesAt.toISOString() }) };
        if (id) await api.patch(`/voting/mine/${id}`, body);
        else setId((await api.post<MyVote>('/voting/mine', { kind, results: f.results, ...body })).id);
        if (locked) return router.replace(`/voting/mine/${id}`);
      } else if (step === 2) await api.put(`/voting/mine/${id}/options`, { groups });
      else if (step === 3) await api.patch(`/voting/mine/${id}`, { results: f.results });
      else if (live) return router.replace(`/voting/mine/${id}`);
      else return setDone(await api.post<MyVote>(`/voting/mine/${id}/publish`));
      setStep(back ? 4 : step + 1); setBack(false);
    } catch (e) { fail(e, step === 4 ? 'Your vote was not published. It is saved as a draft. Check your connection and try again.' : 'This was not saved. What you wrote is still here. Check your connection and try again.'); } finally { setBusy(false); }
  };
  const leave = async () => {
    if (step > 0 && !done && !locked && !back) return setStep(step - 1);
    if (back) { setBack(false); return setStep(4); }
    router.push(live || locked ? `/voting/mine/${id}` : id ? '/voting/mine' : '/?tab=events&view=voting');
  };

  const addGroup = async () => { const name = (await askText(`Name the ${k!.group}.`))?.trim().slice(0, VOTE_LIMITS.groupName); if (name) { setGroups([...groups, { name, options: [] }]); setError(''); } };
  const edit = (i: number, g: Group | null) => { setGroups(g ? groups.map((x, j) => (j === i ? g : x)) : groups.filter((_, j) => j !== i)); setError(''); };
  const move = (i: number, by: number) => { const next = [...groups]; const [g] = next.splice(i, 1); next.splice(i + by, 0, g!); setGroups(next); setMenu(null); };

  if (done) return (
    <Frame>
      <div className="grid min-h-[75svh] content-center"><Finish size="page" outcome="done" heading="h1" testId="vote-ready" title="Your vote is ready" body={done.phase === 'UPCOMING' ? `It opens ${voteTime(done.opensAt)}.` : `It is open now and closes ${voteTime(done.closesAt)}.`}
        actions={<><button type="button" className={MAIN} onClick={() => setInvite(true)}>Invite people</button><Link href={`/voting/${done.slug}`} className={QUIET} data-testid="vote-see">See it as a member</Link><Link href="/?tab=events&view=voting" className={QUIET}>Done</Link></>} /></div>
      {invite && <InviteToVote id={done.id} slug={done.slug} title={done.title} member onClose={() => setInvite(false)} />}
    </Frame>
  );
  if (!ready || status !== 'authenticated') return <Frame>{error ? <Note tone="bad" role="alert">{error}</Note> : <div className="h-64 animate-pulse rounded-3xl bg-[#f4efe6]" />}</Frame>;

  return (
    <Frame>
      <div className="mb-4 flex items-center gap-2"><button type="button" onClick={leave} aria-label="Back" className="-ml-2 grid h-11 w-11 place-items-center rounded-full hover:bg-[#f4efe6]"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg></button><span className="text-[1rem] font-bold">{live ? 'Change vote' : 'New vote'}</span><NiaButton className="ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-[#f4efe6]" /></div>
      {!locked && <Steps at={step} of={5} label={`Step ${step + 1} of 5, ${STEP[step]}`} />}
      <div ref={top} tabIndex={-1} className="mt-5 grid gap-4 outline-none" data-testid={`vote-step-${step}`}>
        {step === 0 && (<>
          <H>What are you voting on?</H>
          {(['LEADERSHIP', 'AWARD'] as const).map((x) => (
            <button key={x} type="button" onClick={() => choose(x)} data-testid={`vote-kind-${x}`} className="relative block h-[15.5rem] w-full overflow-hidden rounded-[20px] text-left text-white transition active:scale-[0.985]">
              <VoteArt kind={x} cover={null} under /><span className="absolute inset-0 bg-gradient-to-b from-transparent from-35% to-black/90 to-75%" />
              <span className="absolute inset-x-[18px] bottom-4"><b className="block text-[1.3rem]">{KINDS[x].title}</b><span className="mt-0.5 block text-[0.92rem] leading-snug">{KINDS[x].line}</span><span className="mt-1 block text-[0.82rem]">{KINDS[x].eg}</span></span>
            </button>
          ))}
          <button type="button" onClick={() => choose('QUESTION')} data-testid="vote-kind-QUESTION" className="flex w-full items-center gap-3.5 rounded-[18px] border border-[#e9e4da] bg-white p-3 text-left transition active:scale-[0.985]"><span className="h-16 w-16 shrink-0 overflow-hidden rounded-[13px]"><VoteArt kind="QUESTION" cover={null} /></span><span><b className="block">{KINDS.QUESTION.title}</b><span className="block text-[0.85rem] leading-snug text-[#5d6474]">{KINDS.QUESTION.line} For example: {KINDS.QUESTION.eg}</span></span></button>
        </>)}

        {step === 1 && k && (<>
          <H>{locked ? 'Picture and description' : k.name}</H>
          {locked ? <Note>Somebody has already voted, so only these two can change.</Note> : <Field label={kind === 'QUESTION' ? 'Question' : 'Name'}><input value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={VOTE_LIMITS.title[1]} className={input} placeholder={k.placeholder} data-testid="vote-title" /></Field>}
          <Field label="About (optional)"><textarea value={f.about} onChange={(e) => set({ about: e.target.value })} maxLength={VOTE_LIMITS.about} className={textarea} placeholder={kind === 'LEADERSHIP' ? 'What will the new leaders do?' : 'What is this vote for?'} data-testid="vote-about" /></Field>
          {!locked && <ul className="divide-y divide-[#f4efe6] rounded-2xl border border-[#e9e4da]">
            <Line small="Opens" big={f.opens ? voteTime(opensAt.toISOString()) : 'Now, when you publish'} onClick={() => setWhen('opens')} testId="vote-opens" />
            <Line small="Closes" big={voteTime(closesAt.toISOString())} onClick={() => setWhen('closes')} testId="vote-closes" />
          </ul>}
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { void pickCover(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="relative flex items-center gap-4 overflow-hidden rounded-2xl border border-[#e9e4da] p-3"><span className="h-20 w-28 shrink-0 overflow-hidden rounded-xl"><VoteArt kind={kind} cover={f.cover || null} /></span><span className="min-w-0 flex-1"><span className="block text-[0.9rem] font-semibold">Picture (optional)</span><span className="mt-1 flex flex-wrap gap-x-4"><button type="button" onClick={() => file.current?.click()} className="min-h-10 text-[0.9rem] font-semibold underline">{f.cover ? 'Change' : 'Use my own'}</button>{f.cover && <button type="button" onClick={() => set({ cover: '' })} className="min-h-10 text-[0.9rem] font-semibold text-[#b42318]">Remove</button>}</span></span>{upload && <CoverProgress cover={upload} onRetry={() => file.current?.click()} />}</div>
        </>)}

        {step === 2 && k && (<>
          <H>{kind === 'LEADERSHIP' ? 'Roles and who is standing' : kind === 'AWARD' ? 'Categories and nominees' : 'The answers'}</H>
          {groups.map((g, i) => (
            <section key={i} className="rounded-2xl border border-[#e9e4da] px-4 pb-2 pt-3" data-testid="vote-group">
              {kind !== 'QUESTION' && <header className="flex items-center gap-2"><b className="min-w-0 flex-1 break-words text-[1.08rem]">{g.name}</b><button type="button" aria-label={`Change ${g.name}`} onClick={() => setMenu(i)} className="grid h-11 w-11 place-items-center rounded-full text-[1.3rem] leading-none">⋯</button></header>}
              {g.options.map((o, j) => (
                <div key={j} className="flex min-h-14 items-center gap-3 border-b border-[#f4efe6] py-2">
                  {kind !== 'QUESTION' && <Face name={o.name} photo={null} size={40} at={j} />}
                  <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{o.name}</span>{(o.username || o.about) && <span className="block truncate text-[0.82rem] text-[#5d6474]">{[o.username, o.about].filter(Boolean).join(' · ')}</span>}</span>
                  <button type="button" aria-label={`Remove ${o.name}`} onClick={async () => { if (!o.username || (await askConfirm(`Remove ${o.name}?`))) edit(i, { ...g, options: g.options.filter((_, x) => x !== j) }); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#b42318]"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg></button>
                </div>
              ))}
              {g.options.length < VOTE_LIMITS.options[1] && <button type="button" onClick={() => setAdding(i)} className="min-h-12 text-[0.95rem] font-semibold underline" data-testid="vote-add">{k.add}</button>}
            </section>
          ))}
          {kind !== 'QUESTION' && groups.length < VOTE_LIMITS.groups && <button type="button" onClick={addGroup} className={QUIET} data-testid="vote-add-group">Add a {k.group}</button>}
        </>)}

        {step === 3 && k && (<>
          <H>The rules</H>
          <ul className="divide-y divide-[#e9e4da] rounded-2xl bg-[#f7f4ee] px-4"><Fact big={k.rule} small="People can change their vote until voting closes" /><Fact big="Everyone on Enhakkore can vote" small="People need an account with a confirmed email" /></ul>
          <h2 className="mt-2 text-[1.05rem] font-bold">When do people see the results?</h2>
          <div role="radiogroup" aria-label="When do people see the results?" className="divide-y divide-[#f4efe6] rounded-2xl border border-[#e9e4da]">
            {([['HIDDEN_UNTIL_CLOSE', 'After voting closes', 'Before then, only you and our safety team can see the totals. Voters are told this.'], ['LIVE', 'While people vote', 'Everyone sees the totals as they change.']] as const).map(([v, big, small]) => <button key={v} type="button" role="radio" aria-checked={f.results === v} onClick={() => set({ results: v })} data-testid={`vote-results-${v}`} className="flex min-h-[4.5rem] w-full items-center gap-3 px-4 py-3 text-left"><span className="flex-1"><b className="block">{big}</b><span className="block text-[0.85rem] leading-snug text-[#5d6474]">{small}</span></span><Ring on={f.results === v} /></button>)}
          </div>
        </>)}

        {step === 4 && k && (<>
          <H>{live ? 'What would you like to change?' : 'Check before it goes out'}</H>
          <div className="relative h-52 overflow-hidden rounded-[20px] text-white"><VoteArt kind={kind} cover={f.cover || null} under /><span className="absolute inset-0 bg-gradient-to-b from-transparent from-35% to-black/90 to-85%" /><span className="absolute inset-x-[18px] bottom-4"><span className="block text-[0.85rem]">{k.title}</span><b className="block break-words text-[1.25rem] leading-tight">{f.title}</b></span></div>
          <ul className="divide-y divide-[#f4efe6] rounded-2xl border border-[#e9e4da]">
            <Line big={f.opens ? `${voteTime(opensAt.toISOString())}` : live ? 'Open' : 'Opens when you publish'} small={`Closes ${voteTime(closesAt.toISOString())}`} under onClick={() => { setBack(true); setStep(1); }} edit />
            <Line big={kind === 'QUESTION' ? groups.flatMap((g) => g.options.map((o) => o.name)).join(', ') || 'No answers yet' : groups.map((g) => g.name).join(', ') || 'Nobody yet'} small={`${groups.reduce((n, g) => n + g.options.length, 0)} ${k.person}s`} under onClick={() => { setBack(true); setStep(2); }} edit />
            <Line big={k.rule} small={`Results: ${f.results === 'LIVE' ? 'while people vote' : 'after voting closes'}`} under onClick={() => { setBack(true); setStep(3); }} edit />
          </ul>
          <Note>After the first vote, the names, the dates and the rules cannot change.</Note>
        </>)}

        {error && <Note tone="bad" role="alert" data-testid="vote-maker-error">{error}</Note>}
        {step > 0 && <Send busy={busy} onClick={save} disabled={!!upload && !upload.error} className={`${MAIN} mt-1 w-full`} data-testid="vote-continue">{locked ? 'Save' : step === 4 ? (live ? 'Done' : 'Publish') : back ? 'Save' : 'Continue'}</Send>}
      </div>

      {when && <WhenSheet title={when === 'opens' ? 'Voting opens' : 'Voting closes'} now={when === 'opens'} value={when === 'opens' ? f.opens : f.closes} onPick={(v) => (when === 'opens' ? set({ opens: v }) : v && set({ closes: v }))} onClose={() => setWhen(null)} />}
      {adding !== null && k && <AddSheet title={k.add} people={kind !== 'QUESTION'} taken={groups[adding]!.options} onAdd={(o) => edit(adding, { ...groups[adding]!, options: [...groups[adding]!.options, o] })} onClose={() => setAdding(null)} />}
      {menu !== null && (
        <Sheet title={groups[menu]!.name} onClose={() => setMenu(null)}>
          <div className="grid">
            <button type="button" className={ITEM} onClick={async () => { const i = menu; setMenu(null); const name = (await askText('New name', groups[i]!.name))?.trim().slice(0, VOTE_LIMITS.groupName); if (name) edit(i, { ...groups[i]!, name }); }}>Rename</button>
            {menu > 0 && <button type="button" className={ITEM} onClick={() => move(menu, -1)}>Move up</button>}
            {menu < groups.length - 1 && <button type="button" className={ITEM} onClick={() => move(menu, 1)}>Move down</button>}
            <button type="button" className={`${ITEM} text-[#b42318]`} onClick={async () => { const i = menu; setMenu(null); if (await askConfirm(`Remove ${groups[i]!.name}? Everyone in it is removed too.`)) edit(i, null); }}>Remove</button>
          </div>
        </Sheet>
      )}
    </Frame>
  );
}

const ITEM = 'min-h-14 border-b border-[#f4efe6] text-left font-semibold';
const H = ({ children }: { children: React.ReactNode }) => <h1 className="text-[1.6rem] font-extrabold leading-tight tracking-tight">{children}</h1>;
export const Frame = ({ children }: { children: React.ReactNode }) => <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-[max(0.75rem,env(safe-area-inset-top))] text-[#111521] sm:px-6 sm:pt-6">{children}</div>;
const Fact = ({ big, small }: { big: string; small: string }) => <li className="py-3"><b className="block">{big}</b><span className="block text-[0.85rem] text-[#5d6474]">{small}</span></li>;
function Line({ big, small, under, edit, onClick, testId }: { big: string; small: string; under?: boolean; edit?: boolean; onClick: () => void; testId?: string }) {
  const s = <span className="block text-[0.82rem] text-[#5d6474]">{small}</span>;
  return <li><button type="button" onClick={onClick} data-testid={testId} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left"><span className="min-w-0 flex-1">{!under && s}<b className="line-clamp-2 break-words text-[0.98rem]">{big}</b>{under && s}</span>{edit ? <span className="text-[0.88rem] font-semibold text-[#5d6474] underline">Edit</span> : <span aria-hidden className="text-[#8d93a1]">›</span>}</button></li>;
}

function WhenSheet({ title, now, value, onPick, onClose }: { title: string; now: boolean; value: { d: string; t: string } | null; onPick: (v: { d: string; t: string } | null) => void; onClose: () => void }) {
  const v = value ?? { d: '', t: '08:00' };
  const other = !TIMES.includes(v.t);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="grid gap-5">
        {now && <button type="button" onClick={() => onPick(null)} aria-pressed={!value} className={`${pill(!value)} justify-self-start`}>Now, when I publish</button>}
        <div className="grid gap-2"><p className="text-[0.85rem] font-semibold">Day</p><DayStrip value={v.d} label="Choose a day" onPick={(d) => onPick({ d, t: v.t })} /><label className="flex items-center gap-2 text-[0.85rem] text-[#5d6474]">Another day <input type="date" value={v.d} min={ymd(new Date())} onChange={(e) => e.target.value && onPick({ d: e.target.value, t: v.t })} className="h-11 rounded-xl border border-[#e9e4da] bg-white px-3 text-[0.95rem] text-[#0b0e16]" /></label></div>
        <div className="grid gap-2"><p className="text-[0.85rem] font-semibold">Time</p><div className="flex flex-wrap gap-1.5">{TIMES.map((t) => <button key={t} type="button" disabled={!v.d} aria-pressed={v.t === t} onClick={() => onPick({ d: v.d, t })} className={pill(!!v.d && v.t === t)}>{t}</button>)}<input type="time" value={v.t} disabled={!v.d} onChange={(e) => e.target.value && onPick({ d: v.d, t: e.target.value })} aria-label="Exact time" className={`h-10 rounded-full border px-3 text-[0.9rem] ${other && v.d ? 'border-[#0b0e16]' : 'border-[#e9e4da]'} bg-white text-[#0b0e16]`} /></div></div>
      </div>
    </Sheet>
  );
}

function AddSheet({ title, people, taken, onAdd, onClose }: { title: string; people: boolean; taken: { name: string; username: string | null }[]; onAdd: (o: { name: string; about: string; username: string | null }) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [username, setUsername] = useState<string | null>(null);
  const twice = taken.some((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase());
  const add = (close: boolean) => { onAdd({ name: name.trim(), about: about.trim(), username }); setName(''); setAbout(''); setUsername(null); if (close) onClose(); };
  return (
    <Sheet title={title} onClose={onClose} footer={<div className="grid grid-cols-2 gap-2"><button type="button" className={QUIET} disabled={!name.trim() || twice} onClick={() => add(false)}>Add another</button><button type="button" className={MAIN} disabled={!name.trim() || twice} onClick={() => add(true)} data-testid="vote-add-save">Add</button></div>}>
      <div className="grid gap-4">
        {people && (username
          ? <div className="flex items-center gap-3 rounded-2xl bg-[#f7f4ee] px-4 py-3"><span className="min-w-0 flex-1"><span className="block text-[0.82rem] text-[#5d6474]">Member</span><b className="block truncate">{username}</b></span><button type="button" onClick={() => setUsername(null)} className="min-h-10 text-[0.9rem] font-semibold underline">Remove</button></div>
          : <FindMember placeholder="Find a member by username" skip={taken.map((o) => o.username ?? '')} onPick={(m) => { setUsername(m.username); setName(m.firstName); }} />)}
        <Field label={people ? (username ? 'Name people see' : 'Or type a name') : 'Answer'} error={twice ? 'This one is already there.' : undefined}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={VOTE_LIMITS.optionName} className={input} data-testid="vote-add-name" /></Field>
        <Field label="A few words (optional)"><textarea value={about} onChange={(e) => setAbout(e.target.value)} maxLength={VOTE_LIMITS.optionAbout} className={textarea} /></Field>
        {people && username && <p className="text-[0.82rem] leading-relaxed text-[#5d6474]">They are told their name is in this vote. Their picture and profile follow their own privacy settings.</p>}
      </div>
    </Sheet>
  );
}
