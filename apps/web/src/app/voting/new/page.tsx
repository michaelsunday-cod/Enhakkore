import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VoteMaker } from '@/components/voting/VoteMaker';

export const metadata: Metadata = { title: 'New vote', description: 'Choose leaders, give an award or ask a question.', robots: { index: false } };

export default function NewVotePage() {
  return <main id="main" className="min-h-[100dvh] bg-white"><Suspense fallback={null}><VoteMaker /></Suspense></main>;
}
