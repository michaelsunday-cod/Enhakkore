import type { Prisma, VotingCampaign } from '@prisma/client';
import { ApiError } from '../lib/http';
import { prisma } from '../lib/prisma';
import { retryOnConflict } from '../lib/txConflict';
import { mayViewProfile } from './ageSafety';
import { DELETED_PERSON } from './deletedAccounts';
import { notify, notifyMany } from './notifications';
import { ownersHiddenFrom } from './ownerPresence';
import { blockedSet } from './social';

/* ==========================================================================
   Votes made by members (docs/VOTING-ARCHITECTURE.md)
   --------------------------------------------------------------------------
   Casting, changing, closing and cancelling all lock the campaign's row first,
   so a vote sent while voting closes is either counted before or refused
   after, never in between. One member has one record per role, award or
   question; changing a vote changes that record and never adds another.
   ========================================================================== */

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 20_000 };

/** Runs `work` on the campaign as it stands, with nobody else able to change it until it ends. */
export function withCampaign<T>(id: string, work: (tx: Tx, c: VotingCampaign) => Promise<T>): Promise<T> {
  return retryOnConflict(() => prisma.$transaction(async (tx) => {
    await tx.votingCampaign.updateMany({ where: { id }, data: { allowance: { increment: 0 } } });
    const c = await tx.votingCampaign.findUnique({ where: { id } });
    if (!c) throw ApiError.notFound('This campaign is not available.');
    return work(tx, c);
  }, TX), 6);
}

export const isMemberVote = (c: { origin: string }) => c.origin === 'MEMBER';
const slotOf = (userId: string, category: string | null) => `u:${userId}:g:${category ?? ''}`;

/** Refuses unless voting is open at this moment. */
export function assertOpen(c: { status: string; opensAt: Date; closesAt: Date }, now = new Date()) {
  if (!['PUBLISHED', 'PAUSED', 'CLOSED'].includes(c.status)) throw ApiError.notFound('This campaign is not available.');
  if (c.status === 'CLOSED' || now >= c.closesAt) throw ApiError.conflict('Voting has closed.', 'closed');
  if (c.status === 'PAUSED') throw ApiError.conflict('Voting is paused by the organiser. Try again later.', 'paused');
  if (now < c.opensAt) throw ApiError.conflict(`Voting opens on ${c.opensAt.toUTCString()}.`, 'not_open');
}

/** Saves a member's choices, all or none. Roles they left out stay as they were. */
export function castBallot(campaignId: string, userId: string, choices: string[], ipHash: string) {
  return withCampaign(campaignId, async (tx, c) => {
    assertOpen(c);
    const picked = await tx.votingCandidate.findMany({ where: { id: { in: choices }, campaignId: c.id, status: 'ACTIVE' }, select: { id: true, name: true, number: true, category: true } });
    if (picked.length !== new Set(choices).size) throw ApiError.badRequest('One of your choices is not in the running any more. Choose again.');
    if (new Set(picked.map((p) => p.category ?? '')).size !== picked.length) throw ApiError.badRequest('Choose one in each group.');
    const now = new Date();
    let changed = 0;
    for (const p of picked) {
      const slotKey = slotOf(userId, p.category);
      const mine = await tx.vote.findUnique({ where: { campaignId_slotKey: { campaignId: c.id, slotKey } } });
      if (!mine) {
        await tx.vote.create({ data: { campaignId: c.id, candidateId: p.id, userId, slotKey, ipHash } });
        changed += 1;
      } else if (mine.status !== 'COUNTED') {
        throw ApiError.conflict('Your vote was cancelled by our team, so it cannot be changed.', 'vote_cancelled');
      } else if (mine.candidateId !== p.id) {
        const done = await tx.vote.updateMany({ where: { id: mine.id, status: 'COUNTED' }, data: { candidateId: p.id, changedAt: now, ipHash } });
        if (!done.count) throw ApiError.conflict('Your vote was cancelled by our team, so it cannot be changed.', 'vote_cancelled');
        changed += 1;
      }
    }
    return { changed, picked };
  });
}

/* --------------------------- The people named in a vote --------------------------- */

/**
 * The members behind the usernames a creator picked, by the rules of the username picker. Anyone the creator
 * may not find (a block, a hidden profile, an invisible owner) is reported like a name that does not exist.
 */
export async function linkedMembers(creator: { id: string; permissions?: string[] }, usernames: string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(usernames.map((u) => u.trim().replace(/^@/, '').toLowerCase()).filter(Boolean))];
  if (!wanted.length) return new Map();
  const [rows, blocked, hidden] = await Promise.all([
    prisma.user.findMany({ where: { username: { in: wanted }, status: 'ACTIVE', isDemo: false, OR: [{ profileVisibility: { not: 'HIDDEN' } }, { id: creator.id }] }, select: { id: true, username: true, dateOfBirth: true } }),
    blockedSet(creator.id),
    ownersHiddenFrom(creator),
  ]);
  const found = new Map<string, string>();
  for (const u of rows) {
    if (blocked.has(u.id) || hidden.includes(u.id) || !(await mayViewProfile(creator, u))) continue;
    found.set(u.username!, u.id);
  }
  const missing = wanted.find((u) => !found.has(u));
  if (missing) throw ApiError.unprocessable(`We could not find ${missing}. Check the username, or type their name instead.`);
  return found;
}

/**
 * The picture and profile of each linked member, for this viewer. One rule for everybody, whatever their age:
 * a visitor sees the name alone; a member also sees the picture and the way to the profile when that person's
 * own settings let them.
 */
export async function peopleFor(viewer: { id: string; role?: string; permissions?: string[]; scope?: string } | null | undefined, memberIds: (string | null)[]): Promise<Map<string, { username: string; photo: string | null }>> {
  const ids = [...new Set(memberIds.filter((id): id is string => !!id))];
  const out = new Map<string, { username: string; photo: string | null }>();
  if (!viewer || !ids.length) return out;
  const [rows, blocked, hidden] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE', username: { not: null }, OR: [{ profileVisibility: { not: 'HIDDEN' } }, { id: viewer.id }] }, select: { id: true, username: true, avatarUrl: true, dateOfBirth: true } }),
    blockedSet(viewer.id),
    ownersHiddenFrom(viewer),
  ]);
  for (const u of rows) {
    if (blocked.has(u.id) || hidden.includes(u.id) || !(await mayViewProfile(viewer, u))) continue;
    out.set(u.id, { username: u.username!, photo: u.avatarUrl });
  }
  return out;
}

/* ------------------------------------ Notices ------------------------------------ */

const linkOf = (c: { slug: string }) => `/voting/${c.slug}`;

/** Tells each linked member, once, that their name is in this vote. */
export async function tellNamed(c: { id: string; slug: string; title: string; createdById: string | null }) {
  const named = await prisma.votingCandidate.findMany({ where: { campaignId: c.id, memberId: { not: null }, status: 'ACTIVE' }, select: { memberId: true } });
  await notifyMany(named.map((n) => n.memberId!).filter((id) => id !== c.createdById), { type: 'INVITATION', title: 'Your name is in a vote', body: `${c.title}. Open it to see it or report it.`, link: linkOf(c), dedupeKey: `vote-named:${c.id}` });
}

const votersOf = async (campaignId: string) => (await prisma.vote.groupBy({ by: ['userId'], where: { campaignId, status: 'COUNTED' } })).map((v) => v.userId);

/** "Voting has closed" for every member's vote that closed since the last look. Sent once, and never with a count. */
export async function sendVoteClosedNotices(now = new Date()) {
  const due = await prisma.votingCampaign.findMany({ where: { origin: 'MEMBER', closeNoticeAt: null, closesAt: { lte: now }, status: { in: ['PUBLISHED', 'PAUSED', 'CLOSED'] } }, select: { id: true, slug: true, title: true, createdById: true }, orderBy: { closesAt: 'asc' }, take: 50 });
  for (const c of due) {
    const mine = await prisma.votingCampaign.updateMany({ where: { id: c.id, closeNoticeAt: null }, data: { closeNoticeAt: now } });
    if (!mine.count) continue;
    await notifyMany([...new Set([...(c.createdById ? [c.createdById] : []), ...(await votersOf(c.id))])], { type: 'ANNOUNCEMENT', title: 'Voting has closed', body: `${c.title}. See the results.`, link: linkOf(c), dedupeKey: `vote-closed:${c.id}` });
  }
}

export async function tellCancelled(c: { id: string; slug: string; title: string; createdById: string | null }) {
  await notifyMany((await votersOf(c.id)).filter((id) => id !== c.createdById), { type: 'ANNOUNCEMENT', title: 'A vote was cancelled', body: `${c.title} was cancelled by its creator.`, link: linkOf(c), dedupeKey: `vote-cancelled:${c.id}` });
}

/** The creator learns what our team changed in their vote. */
export async function tellCreator(c: { slug: string; title: string; origin: string; createdById: string | null }, what: string) {
  if (!isMemberVote(c) || !c.createdById) return;
  await notify({ userId: c.createdById, type: 'ANNOUNCEMENT', title: 'Our team changed your vote', body: `${c.title}: ${what}`, link: linkOf(c) });
}

/* --------------------------------- Deleted accounts --------------------------------- */

/**
 * When an account is deleted: its drafts go, its running votes carry on to their closing time under "Deleted
 * member", and its name leaves every vote it was picked for. Votes it cast stay counted: they hold no name.
 */
export async function forgetVotesOfDeleted(userId: string) {
  await prisma.$transaction([
    prisma.votingCampaign.deleteMany({ where: { createdById: userId, origin: 'MEMBER', status: 'DRAFT' } }),
    prisma.votingCampaign.updateMany({ where: { createdById: userId, origin: 'MEMBER' }, data: { organiserName: DELETED_PERSON } }),
    prisma.votingCandidate.updateMany({ where: { memberId: userId }, data: { memberId: null, name: DELETED_PERSON, bio: null, photo: null } }),
  ]);
}
