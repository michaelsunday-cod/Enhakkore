import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicShell } from '@/components/layout/PublicShell';
import { apiGet } from '@/lib/api';
import { type PublicCardData, PublicMemberCard } from '@/components/public/PublicMemberCard';
import { RecapFeed } from '@/components/recaps/Recaps';

export const metadata: Metadata = { title: 'Member profile', robots: { index: false } };

/**
 * A member's public card. It shows only what the member chose to show to
 * everyone. No phone number or email is ever part of it; signed-in members see
 * more on the member's full profile.
 */
export default async function PublicCard({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const card = await apiGet<PublicCardData>(`/public/u/${encodeURIComponent(username)}`, 60);
  if (!card) notFound();
  return (
    <PublicShell>
      <section className="shell max-w-2xl py-8">
        <PublicMemberCard username={username} initial={card}>
          {/* Their recaps, as far as their profile visibility allows this viewer. */}
          <div className="mt-6"><RecapFeed user={username} onlyWhenAny title="Recaps" /></div>
        </PublicMemberCard>
      </section>
    </PublicShell>
  );
}
