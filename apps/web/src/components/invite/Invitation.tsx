'use client';

import { formatInZone, formatMoney, inviteAnswer, inviteCalls, inviteCard, inviteFaces, invitePath, invitedPage, type InviteAction, type InviteCard, type InviteTarget } from '@enhakkore/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BrandMark } from '@/components/brand/BrandMark';
import { SmartImage } from '@/components/public/SmartImage';
import { FinishMark } from '@/components/ui/Finish';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session';

type Reply = Record<string, unknown>;

const JOIN: Record<InviteAction, string> = { join: 'Join', request: 'Ask to join', waitlist: 'Join the waiting list', going: 'I’m going', tickets: 'Get a ticket' };
const CLOSED: Partial<Record<InviteCard['state'], string>> = {
  ended: 'This has already happened.',
  cancelled: 'This was cancelled.',
  closed: 'This is not taking people right now.',
  locked: 'This is private. You need an invitation link or the password.',
};
const MAIN = 'inline-flex min-h-[3.25rem] w-full items-center justify-center rounded-xl bg-[var(--brand-on-ground)] px-5 text-center text-[1.0625rem] font-bold text-[color:var(--brand-ground)] disabled:opacity-60';
const QUIET = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl px-5 text-center text-[1rem] font-semibold text-white ring-1 ring-white/40 hover:bg-white/10';

/** One line under the title, in the words that fit what it is. */
function hostLine(card: InviteCard): string | null {
  if (!card.host) return null;
  return card.kind === 'community' ? `Part of ${card.host}` : card.kind === 'guild' ? card.host : `Hosted by ${card.host}`;
}

/**
 * The invitation card. Everyone who opens an invitation sees it first, signed in or not, and decides
 * here. Joining without an account creates one and comes straight back. It shows only what the
 * server gives this viewer, and says "you're in" only once the server has.
 */
export function Invitation({ target, initial }: { target: InviteTarget; initial: Reply | null }) {
  const { status } = useSession();
  const [reply, setReply] = useState<Reply | null>(initial);
  const [problem, setProblem] = useState<'gone' | 'offline' | null>(null);
  const [answer, setAnswer] = useState<ReturnType<typeof inviteAnswer> | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  /** A verified guild is one per game: the server asks before it moves somebody. */
  const [moving, setMoving] = useState(false);
  const { kind, slug, code } = target;
  const calls = inviteCalls(target);
  const here = invitePath(target);
  const page = invitedPage(target);
  const member = status === 'authenticated';

  const readPath = calls.read;
  const load = useCallback(async () => {
    setProblem(null);
    try {
      setReply(await api.get<Reply>(readPath));
    } catch (caught) {
      setProblem(caught instanceof ApiError && caught.status === 404 ? 'gone' : 'offline');
    }
  }, [readPath]);
  useEffect(() => {
    // The page came with what anyone may see; a member also needs their own answer.
    if (status === 'authenticated' || (status === 'anonymous' && !initial)) void load();
  }, [status, initial, load]);

  const join = async () => {
    if (!calls.join || busy) return;
    setBusy(true);
    setNote('');
    try {
      setAnswer(inviteAnswer(await api.post<Reply>(calls.join.path, { ...calls.join.body, ...(moving ? { confirmTransfer: true } : {}) })));
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'transfer_needed') setMoving(true);
      setNote(caught instanceof ApiError ? caught.message : 'That did not work. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!reply) {
    return (
      <Ground picture={null}>
        {problem ? (
          <div className="text-center" role="status">
            <h1 className="text-[1.75rem] font-bold leading-tight tracking-[-0.02em]">{problem === 'gone' ? 'This invitation is not available' : 'We could not open the invitation'}</h1>
            <p className="mt-2 text-white/85">{problem === 'gone' ? (member ? 'It may have ended, or part of the link is missing. Ask the person who sent it for a new one.' : 'It may have ended, or it is only for some members. If you have an account, sign in and open it again.') : 'Check your connection and try again.'}</p>
            <div className="mt-6 grid gap-2">
              {problem === 'offline' ? <button type="button" onClick={() => void load()} className={MAIN}>Try again</button> : !member ? <Link href={`/signin?next=${encodeURIComponent(here)}`} className={MAIN}>Sign in</Link> : null}
              <Link href="/" className={QUIET}>Go to Enhakkore</Link>
            </div>
          </div>
        ) : <p role="status" className="py-24 text-center text-white/85">Opening your invitation…</p>}
      </Ground>
    );
  }

  const card = inviteCard({ kind, slug, code }, reply);
  const state = answer?.state ?? card.state;
  const settled = state === 'in' || state === 'waiting';
  const when = card.startsAt ? formatInZone(card.startsAt, card.zone, 'full') : card.repeats;
  const host = hostLine(card);
  const faces = inviteFaces(card);
  return (
    <Ground picture={card.picture}>
      <article data-testid="invitation" data-state={state} className="text-center">
        <p className="text-[0.9375rem] font-semibold text-white">You’re invited</p>
        <h1 className="mt-1.5 text-balance text-[clamp(1.875rem,8vw,2.5rem)] font-bold leading-[1.08] tracking-[-0.025em] text-white [overflow-wrap:anywhere]">{card.title}</h1>
        <div className="mt-3 grid gap-1 text-[1.0625rem] leading-snug text-white/90">
          {when && <p>{when}</p>}
          {card.startsAt && card.repeats && <p>{card.repeats}</p>}
          {card.place && <p>{card.place}</p>}
          {host && <p>{host}</p>}
          {card.price && <p>{formatMoney(card.price as Parameters<typeof formatMoney>[0])}</p>}
          {card.minAge ? <p>For people aged {card.minAge} and over</p> : null}
        </div>
        {(faces.length > 0 || card.count > 0) && (
          <div className="mt-4 flex items-center justify-center gap-2.5">
            {faces.length > 0 && (
              <span aria-hidden className="flex -space-x-2.5">
                {faces.map((p, i) => (
                  <span key={i} className="relative grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-[#3a3a3a] text-xs font-bold text-white ring-2 ring-white/80">
                    {p.picture ? <SmartImage src={p.picture} alt="" fill sizes="36px" className="object-cover" /> : p.name.replace(/^@/, '').slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </span>
            )}
            {card.count > 0 && <span className="text-[0.9375rem] font-semibold text-white">{card.count} {card.counts === 'going' ? 'going' : card.count === 1 ? 'member' : 'members'}</span>}
          </div>
        )}

        <div className="mt-6" aria-live="polite">
          {settled ? (
            <div className="grid justify-items-center gap-3">
              <FinishMark outcome={state === 'in' ? 'done' : 'waiting'} size={56} />
              <p className="text-[1.25rem] font-bold text-white">{state === 'in' ? 'You’re in' : 'Request received'}</p>
              {state === 'waiting' && <p className="-mt-2 text-[0.9375rem] text-white/85">{answer?.message ?? 'You will be told when there is an answer.'}</p>}
              {answer?.chatId && <Link href={`/account/chats/${answer.chatId}`} className={MAIN}>Open the chat</Link>}
              <Link href={page} className={answer?.chatId ? QUIET : MAIN}>See the details</Link>
            </div>
          ) : (
            <div className="grid gap-2">
              {state !== 'open' ? (
                <>
                  <p className="mb-1 text-white">{CLOSED[state]}</p>
                  <Link href={page} className={MAIN}>See the details</Link>
                </>
              ) : !member ? (
                <>
                  <Link href={`/join?next=${encodeURIComponent(here)}`} className={MAIN}>Create an account to join</Link>
                  <Link href={`/signin?next=${encodeURIComponent(here)}`} className={QUIET}>Already a member? Sign in</Link>
                </>
              ) : card.action === 'tickets' ? (
                <Link href={`${page}#register`} className={MAIN}>{JOIN.tickets}</Link>
              ) : (
                <button type="button" onClick={() => void join()} disabled={busy} className={MAIN}>{busy ? 'One moment…' : moving ? 'Yes, move me' : JOIN[card.action]}</button>
              )}
              {note && <p role="alert" className="rounded-xl bg-[#2b2b2b] px-4 py-3 text-[0.9375rem] text-white">{note}</p>}
              {note && code && !moving && <Link href={page} className={QUIET}>See the details</Link>}
              <Link href="/" className="inline-flex min-h-11 items-center justify-center text-[0.9375rem] font-semibold text-white underline-offset-4 hover:underline">Not now</Link>
            </div>
          )}
        </div>
      </article>
    </Ground>
  );
}

/** The cover over the whole screen, sharp at the top and melting into a dark blur where the words are. */
function Ground({ picture, children }: { picture: string | null; children: React.ReactNode }) {
  return (
    <div className="brand-ground th-dark relative flex min-h-[100svh] flex-col overflow-hidden">
      {picture && (
        <div aria-hidden className="absolute inset-0">
          <SmartImage src={picture} alt="" fill sizes="128px" className="scale-125 object-cover blur-2xl" />
          <div className="invite-sharp absolute inset-x-0 top-0 mx-auto h-[62svh] max-w-[46rem]"><SmartImage src={picture} alt="" fill priority sizes="(max-width: 736px) 100vw, 736px" className="object-cover" /></div>
          <div className="invite-shade absolute inset-0" />
        </div>
      )}
      <header className="relative flex px-5 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <Link href="/" aria-label="Enhakkore home" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-black/55 px-4 text-[0.9375rem] font-bold text-white"><BrandMark size={20} />Enhakkore</Link>
      </header>
      <main id="main" className={`relative mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] ${picture ? 'justify-end pt-[26svh]' : 'justify-center pt-6'}`}>
        {!picture && <BrandMark className="mx-auto mb-6 h-24 w-24 text-white" />}
        {children}
      </main>
    </div>
  );
}
