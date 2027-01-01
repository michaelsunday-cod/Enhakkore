import type { Metadata } from 'next';
import { PublicShell } from '@/components/layout/PublicShell';
import { YourVotes } from '@/components/voting/YourVotes';

export const metadata: Metadata = { title: 'Your votes', robots: { index: false } };

export default function YourVotesPage() {
  return <PublicShell app footer={false}><YourVotes /></PublicShell>;
}
