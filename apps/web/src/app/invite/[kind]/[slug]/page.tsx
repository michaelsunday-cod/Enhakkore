import { inviteCalls, inviteCard, inviteTarget, type InviteTarget } from '@enhakkore/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Invitation } from '@/components/invite/Invitation';
import { apiGet } from '@/lib/api';

interface Props { params: Promise<{ kind: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

/** What a signed-out visitor may see: the same public answer the page itself gets. */
const read = cache((path: string) => apiGet<Record<string, unknown>>(path, 60));

async function target({ params, searchParams }: Props): Promise<InviteTarget | null> {
  const [{ kind, slug }, search] = await Promise.all([params, searchParams]);
  const one = (key: string) => (typeof search[key] === 'string' ? (search[key] as string) : '');
  return inviteTarget(kind, decodeURIComponent(slug), new URLSearchParams({ invite: one('invite') || one('code') }).toString());
}

/** The preview a chat app shows for the link. Never listed by search engines: the address may hold a code. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const about = await target(props);
  const reply = about && (await read(inviteCalls(about).read));
  const card = reply ? inviteCard(about, reply) : null;
  const title = card ? `You’re invited: ${card.title}` : 'You’re invited';
  return { title, robots: { index: false, follow: false }, referrer: 'same-origin', openGraph: { title, type: 'website', ...(card?.picture ? { images: [{ url: card.picture }] } : {}) } };
}

/** An invitation opens here first, signed in or not: what, when, where and who, then Join or Not now. */
export default async function InvitePage(props: Props) {
  const about = await target(props);
  if (!about) notFound();
  return <Invitation target={about} initial={await read(inviteCalls(about).read)} />;
}
