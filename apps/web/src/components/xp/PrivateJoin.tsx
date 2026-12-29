'use client';

import { inviteTokenFrom } from '@enhakkore/shared';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { PRIMARY } from './XpUI';

export interface JoinResult { joined: boolean; message?: string; chatId?: string | null }

/** The invitation in this page's address, read after the first paint (the page itself is shared by everyone). */
export function useInvite(): string | null {
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => setInvite(inviteTokenFrom(window.location.search)), []);
  return invite;
}

/**
 * Joining a private community or group: with the invitation in the link, or
 * with its password. The server checks both, counts invitation uses and slows
 * down repeated attempts; nothing here decides who gets in.
 */
export function PrivateJoin({ slug, noun, invite, onJoined }: { slug: string; noun: 'group' | 'community'; invite: string | null; onJoined: (result: JoinResult) => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** An invitation that was refused: the password is offered instead. */
  const [spent, setSpent] = useState(false);
  const useInviteNow = !!invite && !spent;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || (!useInviteNow && !password)) return;
    setBusy(true);
    setError('');
    try {
      await onJoined(await api.post<JoinResult>(`/community/groups/${slug}/join`, useInviteNow ? { invite } : { password }));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not join. Check your connection and try again.');
      // 'forbidden' is the invitation itself (expired, withdrawn, used up or not for here); other refusals are about the person.
      if (useInviteNow && caught instanceof ApiError && caught.code === 'forbidden') setSpent(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 w-full rounded-2xl border border-[#e9e4da] bg-[#fbf9f5] p-4" data-testid="private-join">
      <p className="font-bold">🔒 {useInviteNow ? 'You have an invitation' : `This ${noun} is private`}</p>
      <p id="private-join-help" className="mt-1 text-sm text-[#232838]">{useInviteNow ? `Tap below to join this private ${noun} with your invitation link.` : `Enter the ${noun} password, or open an invitation link from one of its admins.`}</p>
      {!useInviteNow && (
        <div className="mt-3 flex h-12 items-center rounded-xl border border-[#d8d0c2] bg-white focus-within:border-[#8a6630]">
          <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={`${noun === 'group' ? 'Group' : 'Community'} password`} aria-describedby={error ? 'private-join-error' : 'private-join-help'} aria-invalid={!!error} placeholder="Password" className="h-full min-w-0 flex-1 rounded-xl bg-transparent px-4 text-base outline-none" />
          <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} className="h-full shrink-0 px-4 text-sm font-bold text-[#8a6630]">{show ? 'Hide' : 'Show'}</button>
        </div>
      )}
      {error && <p id="private-join-error" role="alert" className="mt-2 text-sm font-semibold text-danger">{error}</p>}
      <button type="submit" disabled={busy || (!useInviteNow && !password)} className={`${PRIMARY} mt-3 w-full disabled:opacity-50`}>{busy ? 'Joining…' : useInviteNow ? 'Accept invitation' : `Join ${noun}`}</button>
    </form>
  );
}
