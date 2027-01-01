import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { VOTE_KINDS, VOTE_LIMITS, VOTE_RESULTS, voteDatesProblem, voteGroupsProblem, type VoteGroupInput, type VoteKind } from '@enhakkore/shared';
import { env } from '../env';
import { ApiError, route } from '../lib/http';
import { uniqueSlug } from '../lib/ids';
import { prisma } from '../lib/prisma';
import { requireConfirmedEmail } from '../services/emailGate';
import { actionLimiter } from '../middleware/rateLimits';
import { requireAuth } from '../middleware/auth';
import { ownAttachment } from '../services/safety';
import { castBallot, isMemberVote, linkedMembers, tellCancelled, tellNamed, sendVoteClosedNotices, withCampaign } from '../services/memberVotes';
import { eligibilityProblem, liveCounts, logVoting, phaseOf } from './voting';

/* ==========================================================================
   Votes made by members (docs/VOTING-ARCHITECTURE.md)
   --------------------------------------------------------------------------
   Mounted before the public voting routes, so "/voting/mine" is never read as
   a vote's address. Everything under /mine answers only the member who made
   the vote; anyone else gets "not found", as for a vote that does not exist.
   ========================================================================== */

export const memberVoting = Router();

const L = VOTE_LIMITS;
const writeLimiter = actionLimiter(60_000, 40, 'Too many changes in a short time. Wait a minute and try again.');
const voteLimiter = actionLimiter(60_000, 20, 'Too many votes in a short time. Wait a minute and try again.');
const notMine = () => ApiError.notFound('That vote is not available.');

/** A hashed request fingerprint for fraud review, never the address itself. */
export function fingerprint(req: Request): string {
  return createHash('sha256').update(`${env.jwtSecret}:voting:${req.ip ?? ''}|${req.get('user-agent') ?? ''}`).digest('hex').slice(0, 32);
}

const fields = {
  title: z.string().trim().min(L.title[0], `Use at least ${L.title[0]} letters for the name.`).max(L.title[1]),
  about: z.string().trim().max(L.about).default(''),
  opensAt: z.coerce.date().nullable().default(null),
  closesAt: z.coerce.date(),
  coverImage: z.union([z.literal(''), z.string().trim().max(500).regex(/^https?:\/\//, 'Choose the picture again.')]).default(''),
  results: z.enum(VOTE_RESULTS).default('HIDDEN_UNTIL_CLOSE'),
};
const createInput = z.object({ kind: z.enum(VOTE_KINDS), ...fields });
const editInput = z.object({
  title: fields.title.optional(), about: z.string().trim().max(L.about).optional(), opensAt: z.coerce.date().nullable().optional(), closesAt: z.coerce.date().optional(),
  coverImage: z.union([z.literal(''), z.string().trim().max(500).regex(/^https?:\/\//, 'Choose the picture again.')]).optional(), results: z.enum(VOTE_RESULTS).optional(),
});
const optionsInput = z.object({
  groups: z.array(z.object({
    name: z.string().trim().max(L.groupName).default(''),
    options: z.array(z.object({ name: z.string().trim().max(L.optionName), about: z.string().trim().max(L.optionAbout).default(''), username: z.string().trim().max(40).nullable().default(null) })).max(60),
  })).max(40),
});

const RULES: Record<VoteKind, string> = {
  LEADERSHIP: 'One vote for each role. You can change your vote until voting closes.',
  AWARD: 'One vote in each category. You can change your vote until voting closes.',
  QUESTION: 'One vote for each member. You can change your vote until voting closes.',
};

/** A vote's picture is one its maker uploaded: everyone who opens the page loads it, so another website would learn who they are. */
function assertOwnPicture(req: Request, url: string | undefined, already?: string | null) {
  if (url && url !== already && !ownAttachment(url, req.get('host'))) throw ApiError.unprocessable('Choose the picture again.');
}

async function mineOr404(req: Request) {
  const c = await prisma.votingCampaign.findUnique({ where: { id: String(req.params.id) } });
  if (!c || !isMemberVote(c) || c.createdById !== req.auth!.id || c.status === 'ARCHIVED') throw notMine();
  return c;
}

const locked = () => ApiError.conflict('Somebody has already voted, so this can no longer change.', 'locked_after_votes');
const ended = () => ApiError.conflict('This vote has ended, so it can no longer change.', 'ended');
const isLive = (c: { status: string; closesAt: Date; opensAt: Date }) => ['PUBLISHED', 'PAUSED'].includes(c.status) && phaseOf(c) !== 'CLOSED';

const summary = (c: { id: string; slug: string; title: string; kind: string | null; status: string; coverImage: string | null; opensAt: Date; closesAt: Date; resultsVisibility: string }) => ({
  id: c.id, slug: c.slug, title: c.title, kind: c.kind, status: c.status, phase: c.status === 'DRAFT' ? null : phaseOf(c), coverImage: c.coverImage,
  opensAt: c.opensAt.toISOString(), closesAt: c.closesAt.toISOString(), results: c.resultsVisibility,
});

memberVoting.get('/mine', requireAuth, route(async (req, res) => {
  const rows = await prisma.votingCampaign.findMany({ where: { origin: 'MEMBER', createdById: req.auth!.id, status: { not: 'ARCHIVED' } }, orderBy: { updatedAt: 'desc' }, take: 100 });
  res.set('Cache-Control', 'private, no-store').json({ items: rows.map(summary) });
}));

memberVoting.post('/mine', requireAuth, requireConfirmedEmail, writeLimiter, route(async (req, res) => {
  const input = createInput.parse(req.body);
  assertOwnPicture(req, input.coverImage);
  const opensAt = input.opensAt ?? new Date();
  const problem = voteDatesProblem(opensAt, input.closesAt);
  if (problem) throw ApiError.unprocessable(problem);
  if ((await prisma.votingCampaign.count({ where: { origin: 'MEMBER', createdById: req.auth!.id, status: 'DRAFT' } })) >= L.drafts) throw ApiError.conflict('You have many unfinished votes. Finish or delete one first.', 'too_many_drafts');
  const me = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.id }, select: { name: true } });
  const c = await prisma.votingCampaign.create({
    data: {
      slug: uniqueSlug(input.title), title: input.title, description: input.about, rules: RULES[input.kind], coverImage: input.coverImage || null, organiserName: me.name.split(' ')[0]!,
      category: { LEADERSHIP: 'Leadership', AWARD: 'Awards', QUESTION: 'Questions' }[input.kind], status: 'DRAFT', opensAt, closesAt: input.closesAt, voteRule: 'ONE_PER_CATEGORY',
      resultsVisibility: input.results, createdById: req.auth!.id, origin: 'MEMBER', kind: input.kind, votesChangeable: true,
    },
  });
  await logVoting(c.id, req.auth!.id, 'CAMPAIGN_CREATED', { title: c.title, by: 'member' });
  res.status(201).json(summary(c));
}));

memberVoting.get('/mine/:id', requireAuth, route(async (req, res) => {
  const c = await mineOr404(req);
  const rows = await prisma.votingCandidate.findMany({ where: { campaignId: c.id }, orderBy: { sortOrder: 'asc' } });
  const handles = new Map((await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.memberId).filter((id): id is string => !!id) } }, select: { id: true, username: true } })).map((u) => [u.id, u.username]));
  const groups: { name: string; options: { id: string; name: string; about: string; username: string | null; withdrawn: boolean }[] }[] = [];
  for (const r of rows) {
    const name = r.category ?? '';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, options: [] }));
    g.options.push({ id: r.id, name: r.name, about: r.bio ?? '', username: r.memberId ? handles.get(r.memberId) ?? null : null, withdrawn: r.status === 'WITHDRAWN' });
  }
  const voted = (await prisma.vote.count({ where: { campaignId: c.id } })) > 0;
  res.set('Cache-Control', 'private, no-store').json({ ...summary(c), about: c.description, groups, locked: voted || !(c.status === 'DRAFT' || isLive(c)) });
}));

memberVoting.patch('/mine/:id', requireAuth, requireConfirmedEmail, writeLimiter, route(async (req, res) => {
  const { id, coverImage: picture } = await mineOr404(req);
  const input = editInput.parse(req.body);
  assertOwnPicture(req, input.coverImage, picture);
  const c = await withCampaign(id, async (tx, now) => {
    if (now.status !== 'DRAFT' && !isLive(now)) throw ended();
    const { about, coverImage, opensAt, results, ...rest } = input;
    const data = { ...rest, ...(about !== undefined ? { description: about } : {}), ...(coverImage !== undefined ? { coverImage: coverImage || null } : {}), ...(opensAt !== undefined ? { opensAt: opensAt ?? new Date() } : {}), ...(results ? { resultsVisibility: results } : {}) };
    // After the first vote only the picture and the description may change.
    const fixed = (['title', 'opensAt', 'closesAt', 'resultsVisibility'] as const).some((k) => data[k] !== undefined && String(data[k]) !== String(now[k]));
    if (fixed && (await tx.vote.count({ where: { campaignId: id } }))) throw locked();
    if (data.opensAt || data.closesAt) {
      const problem = voteDatesProblem(data.opensAt ?? now.opensAt, data.closesAt ?? now.closesAt);
      if (problem) throw ApiError.unprocessable(problem);
    }
    return tx.votingCampaign.update({ where: { id }, data });
  });
  await logVoting(id, req.auth!.id, 'CAMPAIGN_EDITED', { fields: Object.keys(input), by: 'member' });
  res.json(summary(c));
}));

memberVoting.put('/mine/:id/options', requireAuth, requireConfirmedEmail, writeLimiter, route(async (req, res) => {
  const mine = await mineOr404(req);
  const groups = optionsInput.parse(req.body).groups as Required<VoteGroupInput>[];
  const kind = mine.kind as VoteKind;
  const problem = voteGroupsProblem(kind, groups);
  if (problem) throw new ApiError(422, problem.message, 'groups', { group: problem.group });
  const people = await linkedMembers(req.auth!, groups.flatMap((g) => g.options.map((o) => o.username ?? '')));
  await withCampaign(mine.id, async (tx, c) => {
    if (c.status !== 'DRAFT' && !isLive(c)) throw ended();
    if (await tx.vote.count({ where: { campaignId: c.id } })) throw locked();
    // A name our team took out stays out: the list cannot be written again around it.
    if (await tx.votingCandidate.count({ where: { campaignId: c.id, status: 'WITHDRAWN' } })) throw ApiError.conflict('Our team took a name out of this vote, so the list can no longer change.', 'reviewed');
    await tx.votingCandidate.deleteMany({ where: { campaignId: c.id } });
    let n = 0;
    await tx.votingCandidate.createMany({
      data: groups.flatMap((g) => g.options.map((o) => {
        n += 1;
        const handle = o.username?.replace(/^@/, '').toLowerCase();
        return { campaignId: c.id, number: String(n), sortOrder: n, name: o.name, bio: o.about || null, category: kind === 'QUESTION' ? null : g.name, memberId: handle ? people.get(handle)! : null };
      })),
    });
  });
  if (mine.status !== 'DRAFT') await tellNamed(mine);
  await logVoting(mine.id, req.auth!.id, 'OPTIONS_SAVED', { groups: groups.length, options: groups.reduce((a, g) => a + g.options.length, 0), by: 'member' });
  res.json({ ok: true });
}));

memberVoting.post('/mine/:id/publish', requireAuth, requireConfirmedEmail, writeLimiter, route(async (req, res) => {
  const mine = await mineOr404(req);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.id }, select: { name: true } });
  const c = await withCampaign(mine.id, async (tx, now) => {
    if (['PUBLISHED', 'PAUSED'].includes(now.status)) return null; // A second press: it is out already.
    if (now.status !== 'DRAFT') throw ended();
    const at = new Date();
    const problem = voteDatesProblem(now.opensAt, now.closesAt, at);
    if (problem) throw new ApiError(422, problem, 'dates', { step: 1 });
    const options = await tx.votingCandidate.findMany({ where: { campaignId: now.id, status: 'ACTIVE' }, orderBy: { sortOrder: 'asc' } });
    const groups = [...new Set(options.map((o) => o.category ?? ''))].map((name) => ({ name, options: options.filter((o) => (o.category ?? '') === name) }));
    const wrong = voteGroupsProblem(now.kind as VoteKind, groups);
    if (wrong) throw new ApiError(422, wrong.message, 'groups', { step: 2, group: wrong.group });
    const own = { origin: 'MEMBER', createdById: req.auth!.id } as const;
    if ((await tx.votingAudit.count({ where: { actorId: req.auth!.id, action: 'PUBLISHED_BY_MEMBER', createdAt: { gt: new Date(at.getTime() - 86_400_000) } } })) >= L.publishedPerDay) throw ApiError.conflict(`You can publish ${L.publishedPerDay} votes a day. Try again tomorrow.`, 'daily_limit');
    if ((await tx.votingCampaign.count({ where: { ...own, status: { in: ['PUBLISHED', 'PAUSED'] }, closesAt: { gt: at } } })) >= L.openAtOnce) throw ApiError.conflict(`You can have ${L.openAtOnce} votes open at once. Close one first.`, 'open_limit');
    await tx.votingAudit.create({ data: { campaignId: now.id, actorId: req.auth!.id, action: 'PUBLISHED_BY_MEMBER' } });
    return tx.votingCampaign.update({ where: { id: now.id }, data: { status: 'PUBLISHED', opensAt: now.opensAt > at ? now.opensAt : at, organiserName: me.name.split(' ')[0]! } });
  });
  if (c) await tellNamed(c);
  res.json(summary(c ?? (await mineOr404(req))));
}));

/** Notices follow a change that is already saved, so a failed notice never reports the change itself as failed. */
const afterSaved = (notices: Promise<unknown>) => notices.catch((error) => console.error('[voting] notices:', error instanceof Error ? error.message : error));

memberVoting.post('/mine/:id/close', requireAuth, writeLimiter, route(async (req, res) => {
  const mine = await mineOr404(req);
  const c = await withCampaign(mine.id, async (tx, now) => {
    if (phaseOf(now) === 'CLOSED' && ['PUBLISHED', 'PAUSED', 'CLOSED'].includes(now.status)) return now;
    if (!isLive(now)) throw ended();
    if (phaseOf(now) === 'UPCOMING') throw ApiError.conflict('Voting has not opened yet. Cancel the vote instead.', 'not_open');
    // Saved together with its history entry: once closed, a busy database must not answer "try again".
    await logVoting(now.id, req.auth!.id, 'STATUS_CLOSED', { by: 'member', originalClosesAt: now.closesAt.toISOString() }, tx);
    return tx.votingCampaign.update({ where: { id: now.id }, data: { status: 'CLOSED', closesAt: new Date() } });
  });
  await afterSaved(sendVoteClosedNotices());
  res.json(summary(c));
}));

memberVoting.post('/mine/:id/cancel', requireAuth, writeLimiter, route(async (req, res) => {
  const mine = await mineOr404(req);
  const c = await withCampaign(mine.id, async (tx, now) => {
    if (now.status === 'CANCELLED') return now;
    if (!isLive(now)) throw ended();
    await logVoting(now.id, req.auth!.id, 'STATUS_CANCELLED', { by: 'member' }, tx);
    return tx.votingCampaign.update({ where: { id: now.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
  });
  if (mine.status !== 'CANCELLED') {
    await afterSaved(tellCancelled(c));
  }
  res.json(summary(c));
}));

memberVoting.delete('/mine/:id', requireAuth, writeLimiter, route(async (req, res) => {
  const mine = await mineOr404(req);
  const gone = await prisma.votingCampaign.deleteMany({ where: { id: mine.id, status: 'DRAFT', votes: { none: {} } } });
  if (!gone.count) throw ApiError.conflict('Only a draft can be deleted. You can cancel this vote instead.', 'not_draft');
  res.status(204).end();
}));

/** The creator's own early totals. Totals only, never who chose whom, and never kept by any cache. */
memberVoting.get('/mine/:id/results', requireAuth, route(async (req, res) => {
  const c = await mineOr404(req);
  const [counts, voters] = await Promise.all([liveCounts(c.id), prisma.vote.groupBy({ by: ['userId'], where: { campaignId: c.id, status: 'COUNTED' } })]);
  res.set('Cache-Control', 'private, no-store').json({ counts: Object.fromEntries(counts), voters: voters.length, final: phaseOf(c) === 'CLOSED' });
}));

/** Votes, or changes a vote, until closing. Sending the same choices again changes nothing. */
memberVoting.put('/:slug/ballot', requireAuth, requireConfirmedEmail, voteLimiter, route(async (req, res) => {
  const { choices } = z.object({ choices: z.array(z.string().min(1).max(40)).min(1, 'Choose at least one.').max(L.groups) }).parse(req.body);
  const c = await prisma.votingCampaign.findUnique({ where: { slug: String(req.params.slug) } });
  if (!c || !isMemberVote(c)) throw ApiError.notFound('This campaign is not available.');
  const me = await prisma.user.findUnique({ where: { id: req.auth!.id }, select: { status: true, country: true, dateOfBirth: true } });
  const problem = me ? await eligibilityProblem(c, me) : 'Sign in to vote.';
  if (problem) throw ApiError.forbidden(problem);
  const { changed } = await castBallot(c.id, req.auth!.id, choices, fingerprint(req));
  const mine = await prisma.vote.findMany({ where: { campaignId: c.id, userId: req.auth!.id, status: 'COUNTED' }, select: { candidateId: true } });
  res.json({ ok: true, changed, choices: mine.map((v) => v.candidateId), closesAt: c.closesAt.toISOString() });
}));
