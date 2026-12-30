'use client';

import type { ChatProblem } from '@enhakkore/shared';
import Link from 'next/link';

/** In place of a chat that did not open: what happened, and a way on. Says nothing about the chat itself. */
export function ChatUnavailable({ problem, onRetry }: { problem: ChatProblem; onRetry: () => void }) {
  return (
    <div role="alert" data-testid="chat-unavailable" className="mx-auto mt-10 max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm">
      <h2 className="text-lg font-extrabold text-[#111521]">{problem.title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#5d6474]">{problem.body}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {problem.retry && <button type="button" onClick={onRetry} className="inline-flex min-h-11 items-center rounded-full bg-[#d4b07a] px-5 text-sm font-bold text-[#0b0d14]">Try again</button>}
        <Link href="/chats" className={`inline-flex min-h-11 items-center rounded-full px-5 text-sm font-bold ${problem.retry ? 'border border-[#0b0e16] text-[#0b0e16]' : 'bg-[#d4b07a] text-[#0b0d14]'}`}>Go to Chats</Link>
      </div>
    </div>
  );
}
