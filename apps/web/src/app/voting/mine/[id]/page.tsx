import type { Metadata } from 'next';
import { PublicShell } from '@/components/layout/PublicShell';
import { ManageVote } from '@/components/voting/YourVotes';

export const metadata: Metadata = { title: 'Manage vote', robots: { index: false } };

export default async function ManageVotePage({ params }: { params: Promise<{ id: string }> }) {
  return <PublicShell app footer={false}><ManageVote id={(await params).id} /></PublicShell>;
}
