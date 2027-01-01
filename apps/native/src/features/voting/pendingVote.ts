import { getStore } from '@/core/storage/store';

/**
 * What somebody chose in a vote before they had an account, kept on this phone until they are in.
 * It is never sent or put in a link: they still press Vote themselves. Gone after 24 hours, after
 * voting and on signing out.
 */
const KEY = 'enhakkore.pending-vote';
const KEEP_MS = 24 * 60 * 60 * 1000;

interface Kept {
  slug: string;
  choices: Record<string, string>;
  at: number;
  /** Still to be taken back to the vote. */
  go: boolean;
}

function read(now: number): Kept | null {
  const raw = getStore().getString(KEY);
  if (!raw) return null;
  try {
    const kept = JSON.parse(raw) as Partial<Kept>;
    if (typeof kept.slug === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(kept.slug) && typeof kept.at === 'number' && now - kept.at < KEEP_MS && kept.choices && typeof kept.choices === 'object') return kept as Kept;
  } catch {
    // Not ours to read: forgotten below.
  }
  forgetVote();
  return null;
}

export function keepVote(slug: string, choices: Record<string, string>, now = Date.now()) {
  getStore().set(KEY, JSON.stringify({ slug, choices, at: now, go: true }));
}

export function keptVote(slug: string, now = Date.now()): Record<string, string> | null {
  const kept = read(now);
  return kept?.slug === slug ? kept.choices : null;
}

/** The address of the vote they left to sign in, once. The choices stay for the page to read. */
export function takeVotePath(now = Date.now()): string | null {
  const kept = read(now);
  if (!kept?.go) return null;
  getStore().set(KEY, JSON.stringify({ ...kept, go: false }));
  return `/voting/${kept.slug}`;
}

export function forgetVote() {
  getStore().remove(KEY);
}
