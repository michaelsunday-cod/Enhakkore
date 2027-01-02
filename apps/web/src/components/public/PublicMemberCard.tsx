'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { ProfileActions } from '@/components/public/ProfileActions';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session';

export interface PublicCardData {
  name: string;
  username: string | null;
  avatarUrl: string | null;
  coverImage: string | null;
  country: string | null;
  city: string | null;
  headline: string | null;
  bio: string | null;
  interests: string[];
  memberSince: string | null;
  /** Only the name, username and photo are shared until this member accepts the viewer. */
  private?: boolean;
}

/**
 * The card on /u/:username, with what belongs under it. The page arrives as a visitor sees it; a signed-in
 * member gets their own view: more of a private profile, or nothing when it is not available to them.
 */
export function PublicMemberCard({ username, initial, children }: { username: string; initial: PublicCardData; children?: ReactNode }) {
  const { status } = useSession();
  const [card, setCard] = useState(initial);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (status !== 'authenticated') return;
    api.get<PublicCardData>(`/public/u/${encodeURIComponent(username)}`).then(setCard).catch((error) => { if (error instanceof ApiError && error.status === 404) setGone(true); });
  }, [status, username]);
  const place = [card.city, card.country].filter(Boolean).join(', ');
  if (gone) return <p className="py-16 text-center text-ink-muted" data-testid="profile-unavailable">That profile is not available.</p>;
  return (
    <>
    <article className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="aspect-[3/1] bg-gradient-to-br from-[#111521] to-[#07090f]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {card.coverImage && <img src={card.coverImage} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="px-5 pb-6">
        <div className="-mt-12 h-24 w-24 overflow-hidden rounded-full border-4 border-white bg-sand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {card.avatarUrl ? <img src={card.avatarUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-3xl font-bold text-acacia-700">{(card.username ?? card.name).replace('@', '')[0]?.toUpperCase()}</span>}
        </div>
        <h1 className="mt-3 text-2xl font-bold text-ink">{card.username}</h1>
        {card.headline && <p className="mt-1 text-ink-soft">{card.headline}</p>}
        {place && <p className="mt-1 text-sm text-ink-muted">{place}</p>}
        {card.bio && <p className="mt-4 whitespace-pre-line text-[0.9375rem] leading-relaxed text-ink-soft">{card.bio}</p>}
        {card.interests.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {card.interests.map((tag) => <li key={tag} className="chip">{tag}</li>)}
          </ul>
        )}
        {card.private && status === 'authenticated' && <p className="mt-4 rounded-2xl bg-sand px-4 py-3 text-sm text-ink-soft" data-testid="private-profile">This profile is private. You can see more once they follow you or accept your friend request.</p>}
        {card.memberSince && <p className="mt-5 text-xs text-ink-faint">Member since {new Date(card.memberSince).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p>}
        <ProfileActions username={username} />
      </div>
    </article>
    {children}
    </>
  );
}
