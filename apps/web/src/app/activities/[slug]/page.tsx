import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicShell } from '@/components/layout/PublicShell';
import { ActivityDetails, type ActivityResponse } from '@/components/xp/ActivityDetails';
import { apiGet } from '@/lib/api';

export const revalidate = 30;

const load = (slug: string) => apiGet<ActivityResponse>(`/public/activities/${slug}`, 30);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const data = await load((await params).slug);
  return data ? { title: String(data.activity.title), description: data.activity.summary ?? undefined, openGraph: data.activity.coverImage ? { images: [String(data.activity.coverImage)] } : undefined } : { title: 'Activity' };
}

/** Activities of private communities are not found here (no one is signed in on the server): see not-found.tsx. */
export default async function ActivityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  return (
    <PublicShell app footer={false}>
      <ActivityDetails slug={slug} data={data} />
    </PublicShell>
  );
}
