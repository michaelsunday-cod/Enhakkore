import { Suspense } from 'react';
import { AppBar } from '@/components/layout/AppBar';
import { PublicShell } from '@/components/layout/PublicShell';
import { apiGet } from '@/lib/api';
import { ActivitiesDirectory, CommunitiesDirectory } from './Directory';

async function sportsList() {
  const d = await apiGet<{ subcategories: { slug: string; name: string }[] }>('/public/xp/sections/SPORTS', 300);
  return d?.subcategories ?? [];
}

/** Communities: one directory for all communities, filtered by sport, club and country. */
export async function CommunitiesScreen({ back = '/experiences/sports' }: { back?: string }) {
  const [sports, clubs] = await Promise.all([sportsList(), apiGet<{ items: { slug: string; name: string; logoUrl: string | null }[] }>('/public/xp/clubs', 300)]);
  return (
    <PublicShell app footer={false}>
      <AppBar title="Communities" back={back} />
      <Suspense fallback={<div className="h-[60svh]" />}>
        <CommunitiesDirectory sports={sports} clubs={clubs?.items ?? []} />
      </Suspense>
    </PublicShell>
  );
}

/** Create a group, first step: the community it lives in. Choosing one opens that community's own group form. */
export async function ChooseCommunityScreen() {
  const [sports, clubs] = await Promise.all([sportsList(), apiGet<{ items: { slug: string; name: string; logoUrl: string | null }[] }>('/public/xp/clubs', 300)]);
  return (
    <PublicShell app footer={false}>
      <AppBar title="Create a group" back="/account/host/new" />
      <div className="mx-auto max-w-6xl px-4 pt-4 text-[#0b0e16] sm:px-6">
        <h1 className="text-[1.4rem] font-extrabold tracking-tight">Choose a community</h1>
        <p className="mt-1 text-sm text-[#232838]">Every group lives inside a community. Pick the one yours belongs to, then add its name and pictures.</p>
      </div>
      <Suspense fallback={<div className="h-[60svh]" />}>
        <CommunitiesDirectory sports={sports} clubs={clubs?.items ?? []} createGroup />
      </Suspense>
    </PublicShell>
  );
}

/** Activities: one continuous list with All, Upcoming, Following, Country and Date. */
export async function ActivitiesScreen() {
  const sports = await sportsList();
  return (
    <PublicShell app footer={false}>
      <AppBar title="Activities" back="/experiences/sports" />
      <Suspense fallback={<div className="h-[60svh]" />}>
        <ActivitiesDirectory sports={sports} />
      </Suspense>
    </PublicShell>
  );
}
