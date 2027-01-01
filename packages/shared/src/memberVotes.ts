/**
 * Votes made by members (docs/VOTING-ARCHITECTURE.md). The limits and the small rules the website,
 * the app and the server share, so a screen never promises what the server refuses.
 */
export const VOTE_KINDS = ['LEADERSHIP', 'AWARD', 'QUESTION'] as const;
export type VoteKind = (typeof VOTE_KINDS)[number];

export const VOTE_LIMITS = {
  title: [4, 160],
  about: 2000,
  groupName: 80,
  optionName: 120,
  optionAbout: 300,
  groups: 20,
  options: [2, 30],
  minHours: 1,
  maxDays: 90,
  publishedPerDay: 5,
  openAtOnce: 10,
  drafts: 20,
} as const;

export const VOTE_RESULTS = ['HIDDEN_UNTIL_CLOSE', 'LIVE'] as const;
export type VoteResultsChoice = (typeof VOTE_RESULTS)[number];

/** Why someone reports a vote or a name in it. "Something else" needs a few words. */
export const VOTE_REPORT_REASONS = ['This is about me and I do not agree', 'False or harmful', 'Bullying or harassment', 'Hate or violence', 'It could harm a child', 'Something else'] as const;
export const VOTE_REPORT_OTHER = 'Something else';

export interface VoteOptionInput { name: string; about?: string; username?: string | null }
export interface VoteGroupInput { name: string; options: VoteOptionInput[] }

const same = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();

/** The first thing to put right in the groups and names, or null. `group` is its place in the list. */
export function voteGroupsProblem(kind: VoteKind, groups: VoteGroupInput[]): { group: number; message: string } | null {
  const L = VOTE_LIMITS;
  const word = kind === 'LEADERSHIP' ? 'role' : kind === 'AWARD' ? 'category' : 'question';
  const who = kind === 'LEADERSHIP' ? 'candidates' : kind === 'AWARD' ? 'nominees' : 'answers';
  if (!groups.length) return { group: 0, message: `Add a ${word}.` };
  if (kind === 'QUESTION' && groups.length > 1) return { group: 1, message: 'A question has one list of answers.' };
  if (groups.length > L.groups) return { group: L.groups, message: `Add up to ${L.groups}.` };
  const names = new Set<string>();
  for (const [i, g] of groups.entries()) {
    if (kind !== 'QUESTION') {
      if (!g.name.trim()) return { group: i, message: `Name this ${word}.` };
      if (names.has(same(g.name))) return { group: i, message: `There is already a ${word} called ${g.name.trim()}.` };
      names.add(same(g.name));
    }
    const label = kind === 'QUESTION' ? '' : ` for ${g.name.trim()}`;
    if (g.options.length < L.options[0]) return { group: i, message: `Add at least ${L.options[0]} ${who}${label}.` };
    if (g.options.length > L.options[1]) return { group: i, message: `Add up to ${L.options[1]} ${who}${label}.` };
    const seen = new Set<string>();
    for (const o of g.options) {
      if (!o.name.trim()) return { group: i, message: `A name is missing${label}.` };
      if (seen.has(same(o.name))) return { group: i, message: `${o.name.trim()} is there twice${label}.` };
      seen.add(same(o.name));
    }
  }
  return null;
}

/** The first thing wrong with the dates, or null. */
export function voteDatesProblem(opensAt: Date, closesAt: Date, now = new Date()): string | null {
  const from = Math.max(opensAt.getTime(), now.getTime());
  const length = closesAt.getTime() - from;
  if (!Number.isFinite(length)) return 'Choose when voting closes.';
  if (length < VOTE_LIMITS.minHours * 3_600_000) return 'Voting must stay open for at least 1 hour.';
  if (length > VOTE_LIMITS.maxDays * 86_400_000) return `Voting can stay open for up to ${VOTE_LIMITS.maxDays} days.`;
  return null;
}

/** Shares that add up sensibly: whole percentages of the votes in one group. */
export const votePercent = (votes: number, total: number) => (total > 0 ? Math.round((votes / total) * 100) : 0);

/** The ids with the most votes in a group: none when nobody voted, several when it is a tie. */
export function voteLeaders(ids: string[], counts: Record<string, number>): string[] {
  const top = Math.max(0, ...ids.map((id) => counts[id] ?? 0));
  return top ? ids.filter((id) => (counts[id] ?? 0) === top) : [];
}
