import type { Request } from 'express';
import { DOB_CORRECTION_MAX_PER_YEAR, MAX_VALID_AGE, MINIMUM_AGE, ageFrom, ageGroup } from '@enhakkore/shared';
import { ApiError } from '../lib/http';
import { prisma } from '../lib/prisma';
import { audit } from './audit';
import { withdraw } from './nearby';
import { mayPrivatelyMessage } from './ageSafety';

/**
 * Date-of-birth changes (docs/nearby/AGE_SAFETY_POLICY.md, "Date of birth").
 *
 *  - A member adds their date of birth once (PATCH /me) while none valid is on file.
 *  - After that a member cannot change it. They send a correction request
 *    (POST /me/date-of-birth/correction) which the safety team reviews
 *    (/cc/age-reviews, permission `ages.edit`). One pending request at a time.
 *  - Applying a change that crosses 16 always runs applyCategoryChange(): Nearby off and consent
 *    withdrawn, positions deleted, and a 14-day pause for the location features
 *    (User.ageCategoryChangedAt). Everything that depends on being under 18 (a private profile, the
 *    first-message rule) is worked out from the saved date each time, so it follows at once.
 *
 * Audit summaries carry categories, never the dates themselves.
 */

/**
 * Oldest age accepted when a date of birth is entered (sign-up, first set, correction request,
 * staff approval and owner correction): under 100. Far below MAX_VALID_AGE (120), the age at which
 * ageGroup() stops trusting a stored date, so a date accepted today stays a valid date for at least
 * 21 years; and a stored date stays locked even after that (dobIsLocked).
 */
export const MAX_ACCEPTED_AGE = 99;

/** Why a YYYY-MM-DD (or Date) date of birth cannot be accepted, or null when it can. */
export function dobProblem(value: string | Date, at = new Date()): string | null {
  const dob = value instanceof Date ? value : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) return 'Enter a real date of birth.';
  // A calendar date that does not exist (2012-02-31) rolls over in Date: refuse it.
  if (typeof value === 'string' && dob.toISOString().slice(0, 10) !== value) return 'Enter a real date of birth.';
  const age = ageFrom(dob, at);
  if (age === null || age < 0 || age > MAX_ACCEPTED_AGE || age > MAX_VALID_AGE) return 'Enter a real date of birth.';
  if (age < MINIMUM_AGE) return `Enhakkore is for members aged ${MINIMUM_AGE} and over.`;
  return null;
}

/** Parses a YYYY-MM-DD date of birth and applies the platform's validity, maximum- and minimum-age rules. */
export function parseDob(value: string): Date {
  const problem = dobProblem(value);
  if (problem) throw ApiError.badRequest(problem);
  return new Date(`${value}T00:00:00Z`);
}

export const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * A member may set their own date of birth only while none is stored. Once a date is stored it is
 * locked for good, whatever ageGroup() makes of it today: a date that was valid when saved can
 * drift past MAX_VALID_AGE, and must never become self-editable again. Only a stored value that
 * cannot be read as a date at all (legacy garbage) counts as none.
 */
export function dobIsLocked(current: Date | string | null | undefined) {
  return hasStoredDob(current);
}

/** A date of birth is stored (a readable date, valid today or not). */
export function hasStoredDob(current: Date | string | null | undefined) {
  if (current === null || current === undefined) return false;
  return !Number.isNaN(new Date(current).getTime());
}

/** A member's first-date write that lost: 409 dob_locked, unless the winning write saved this very date. */
export class DobAlreadySaved extends Error {}
function dobLockedOrSame(current: Date | null, dob: Date) {
  if (current && dobIsLocked(current) && dayOf(current) === dayOf(dob)) return new DobAlreadySaved();
  return ApiError.conflict(DOB_LOCKED_MESSAGE, 'dob_locked');
}

export const DOB_LOCKED_MESSAGE = 'Your date of birth is already saved. To correct it, send a correction request from your profile; the safety team reviews it.';

/**
 * Crossing 16 changes what the location features allow: Nearby goes off and its consent is withdrawn (the
 * member must read and accept it again after the pause), and friends no longer see their distance. Friends,
 * memberships, conversations and messages are kept.
 */
export async function applyCategoryChange(userId: string) {
  await prisma.nearbyPreference.updateMany({ where: { userId }, data: { status: 'OFF', consentVersion: null, consentAt: null } });
  await withdraw(userId);
  await prisma.user.updateMany({ where: { id: userId }, data: { friendLocation: false } });
}

/**
 * Message requests still waiting for an answer that the first-message rule no longer allows (an adult's
 * request to someone who turns out to be under 18 and does not follow them) are closed. Existing chats need
 * nothing: every message is checked when it is sent.
 */
async function closeRefusedMessageRequests(userId: string) {
  const waiting = await prisma.conversation.findMany({ where: { kind: 'DIRECT', requestStatus: 'PENDING', members: { some: { userId } } }, select: { id: true, requestedById: true, members: { select: { userId: true } } } });
  const refused: string[] = [];
  for (const c of waiting) {
    const to = c.members.find((m) => m.userId !== c.requestedById)?.userId;
    if (c.requestedById && to && !(await mayPrivatelyMessage(c.requestedById, to))) refused.push(c.id);
  }
  if (refused.length) await prisma.conversation.updateMany({ where: { id: { in: refused } }, data: { requestStatus: 'DECLINED' } });
  return refused.length;
}

/**
 * Writes a new date of birth (staff paths only, or a member's first one) and,
 * when the category changes, applies every consequence above. Returns what changed.
 */
export async function writeDateOfBirth(req: Request | null, userId: string, dob: Date, summary: string, opts: { firstSetFrom?: Date | null } = {}) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, dateOfBirth: true, profileVisibility: true } });
  // The member's own first date of birth: only while the value they were checked against (none, or
  // an invalid one) is still the one on file. A concurrent first write that already won makes every
  // other one a locked-date refusal, never an unreviewed change of category.
  const memberFirstSet = 'firstSetFrom' in opts;
  if (memberFirstSet) {
    const expected = opts.firstSetFrom ?? null;
    if (dobIsLocked(expected) || (user.dateOfBirth?.getTime() ?? null) !== (expected?.getTime() ?? null)) throw dobLockedOrSame(user.dateOfBirth, dob);
    user.dateOfBirth = expected;
  }
  const before = ageGroup(user.dateOfBirth);
  const after = ageGroup(dob);
  // Any write that lands in another category than the stored one is a change of category, including
  // a stored date that no longer reads as valid (UNKNOWN) moving to either category. Only a first date
  // (nothing readable stored) is not.
  const changed = hasStoredDob(user.dateOfBirth) && before !== after;
  const now = new Date();
  // Only if the date on file is still the one just read: two concurrent writes cannot both apply.
  const written = await prisma.user.updateMany({
    where: { id: userId, dateOfBirth: user.dateOfBirth },
    data: {
      dateOfBirth: dob,
      ...(changed ? { ageCategoryChangedAt: now, nearbyGaming: false, approxLat: null, approxLng: null, approxLocatedAt: null } : {}),
      ...(after === 'UNDER16' ? { nearbyGaming: false } : {}),
    },
  });
  if (written.count !== 1) {
    if (memberFirstSet) throw dobLockedOrSame((await prisma.user.findUnique({ where: { id: userId }, select: { dateOfBirth: true } }))?.dateOfBirth ?? null, dob);
    throw ApiError.conflict('The date of birth was changed at the same time. Reload and try again.', 'dob_conflict');
  }
  if (changed) await applyCategoryChange(userId);
  const effects = { messageRequestsCancelled: await closeRefusedMessageRequests(userId) };
  await audit(req, {
    action: 'update',
    entityType: 'user',
    entityId: userId,
    summary: `${summary} (category ${before === 'UNKNOWN' ? after : before === after ? `${after}, unchanged` : `${before} → ${after}`}${changed ? `; Nearby off and consent withdrawn; 14-day Nearby pause` : ''}${effects.messageRequestsCancelled ? `; ${effects.messageRequestsCancelled} message request(s) closed` : ''})`,
    sensitive: true,
  });
  return { before, after, categoryChanged: changed, ...effects };
}

export async function correctionLimitProblem(userId: string): Promise<string | null> {
  const pending = await prisma.dobCorrectionRequest.findFirst({ where: { userId, status: 'PENDING' }, select: { id: true } });
  if (pending) return 'You already have a correction request waiting for review.';
  const since = new Date(Date.now() - 365 * 86_400_000);
  const count = await prisma.dobCorrectionRequest.count({ where: { userId, createdAt: { gt: since } } });
  if (count >= DOB_CORRECTION_MAX_PER_YEAR) return `You can send at most ${DOB_CORRECTION_MAX_PER_YEAR} correction requests a year. Contact support if something is still wrong.`;
  return null;
}

/** The member's view of a request: dates are their own, so they may see them. */
export function toMemberRequest(r: { id: string; requestedDob: Date; reason: string; status: string; note: string | null; createdAt: Date; reviewedAt: Date | null }) {
  return { id: r.id, requestedDob: dayOf(r.requestedDob), reason: r.reason, status: r.status, note: r.note, createdAt: r.createdAt.toISOString(), reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null };
}
