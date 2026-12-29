import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ChooseCommunityScreen } from '@/components/xp/DirectoryPages';

export const metadata: Metadata = { title: 'Create a group' };

/**
 * Main communities are created by Enhakkore. Members create groups inside a
 * community (?kind=group: choose the community, then the group's own form), or
 * suggest a new community for the team to review.
 */
export default async function NewCommunity({ searchParams }: { searchParams: Promise<{ kind?: string | string[] }> }) {
  if ((await searchParams).kind !== 'group') redirect('/experiences/suggest');
  return <ChooseCommunityScreen />;
}
