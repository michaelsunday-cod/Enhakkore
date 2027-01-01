import { ADULT_AGE, AGE_CATEGORY_CHANGE_COOLDOWN_DAYS, MINIMUM_AGE, type AgeGroup, activityMinAge, ageFrom, ageGroup, ageGroupDobRange, canPrivatelyInteract, eventMinAge, inAgeCategoryCooldown, isUnder18 } from '@enhakkore/shared';
import type { Prisma } from '@prisma/client';
import { ApiError } from '../lib/http';
import { prisma } from '../lib/prisma';
import { type SpaceRef, spaceCategory } from './spaceAge';

/**
 * Safety for young people (docs/nearby/AGE_SAFETY_POLICY.md, the owner's seven rules of 1 January 2027).
 *
 *  1. Everyone can find everyone in search. There are no age groups.
 *  2. The profile of someone under 18 is private: others see the name, username and photo only, until
 *     that person accepts them (is their friend, or follows them). See privateProfiles().
 *  3. An adult cannot send the first private message to someone under 18. They can chat once the young
 *     person follows them or accepts their friend request. See mayPrivatelyMessage().
 *  4. Everyone can take part in groups and communities together.
 *  5. Either person can block or report the other. A block also closes a private profile again.
 *  6. Nobody's age is shown, and no refusal mentions it.
 *  7. Anything that uses location (Nearby, gaming Nearby, friends' distance) keeps the two earlier groups,
 *     under 16 and 16 or over, and the 14-day pause after a corrected date of birth. Only those features
 *     use ageGroup, canPrivatelyInteract, dobWhere and nearbyGroupOf.
 *
 * A member without a valid date of birth is treated as an adult when they write to someone under 18.
 */

export type { AgeGroup };
export { ageGroup, canPrivatelyInteract, inAgeCategoryCooldown, isUnder18 };

/* ------------------------------ Location features only ------------------------------ */

/** Members whose category changed after this moment are still in the discovery pause. */
export function cooldownCutoff(at = new Date()) {
  return new Date(at.getTime() - AGE_CATEGORY_CHANGE_COOLDOWN_DAYS * 86_400_000);
}

/**
 * Prisma `where` on User that selects exactly one age group, computed from
 * today, for the location features (Nearby, gaming Nearby). Members inside the 14-day pause after a change of category are
 * never selected. Uses the `OR` key: spread it only where the caller has no
 * `OR` of its own, or wrap it in `AND: [...]`.
 */
export function dobWhere(group: AgeGroup, at = new Date()) {
  if (group === 'UNKNOWN') return { dateOfBirth: null };
  const range = ageGroupDobRange(group, at);
  return {
    dateOfBirth: {
      not: null,
      ...(range.bornAfter ? { gt: range.bornAfter } : {}),
      ...(range.bornOnOrBefore ? { lte: range.bornOnOrBefore } : {}),
    },
    OR: [{ ageCategoryChangedAt: null }, { ageCategoryChangedAt: { lte: cooldownCutoff(at) } }],
  };
}

/** Shown during the pause after a change of age category. */
export const AGE_COOLDOWN = `Your date of birth was corrected recently. Nearby is paused for ${AGE_CATEGORY_CHANGE_COOLDOWN_DAYS} days after a correction.`;

/** Refuses (403 age_cooldown) while the member is inside the pause after a change of category. */
export function assertNoAgeCooldown(changedAt: Date | string | null | undefined) {
  if (inAgeCategoryCooldown(changedAt)) throw new ApiError(403, AGE_COOLDOWN, 'age_cooldown');
}

export async function assertUserNotInAgeCooldown(userId: string) {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { ageCategoryChangedAt: true } });
  assertNoAgeCooldown(me?.ageCategoryChangedAt);
}

/** Shown when a member without a valid date of birth opens a feature that uses location. */
export const DOB_REQUIRED = 'Add your date of birth in your profile to use this.';

/** The viewer's group for a location feature; refuses (403 dob_required) without a valid date of birth. */
export function knownGroup(dateOfBirth: Date | string | null | undefined): Exclude<AgeGroup, 'UNKNOWN'> {
  const group = ageGroup(dateOfBirth ?? null);
  if (group === 'UNKNOWN') throw new ApiError(403, DOB_REQUIRED, 'dob_required');
  return group;
}

/* ------------------------------ Private profiles and private messages ------------------------------ */

export const MESSAGE_REFUSED = "You can't message this member yet. You can chat once they follow you or accept your friend request.";
export const INVITE_REFUSED = "You can't join this invitation.";

/** The answer for a member the actor may not reach (blocked, for example): the same as for one that does not exist. */
export const MEMBER_UNAVAILABLE = 'That member is not available.';
export const memberUnavailable = () => ApiError.notFound(MEMBER_UNAVAILABLE);

/**
 * Which of these people have accepted `viewerId`: they are friends, or that person follows the viewer. A block
 * between the two ends it, whoever made it: blocking leaves an old follow in place.
 */
export async function acceptedBy(viewerId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const [blocks, friends, follows] = await Promise.all([
    prisma.block.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: { in: ids } }, { blockedId: viewerId, blockerId: { in: ids } }] }, select: { blockerId: true, blockedId: true } }),
    prisma.connection.findMany({ where: { status: 'ACCEPTED', OR: [{ requesterId: viewerId, addresseeId: { in: ids } }, { addresseeId: viewerId, requesterId: { in: ids } }] }, select: { requesterId: true, addresseeId: true } }),
    prisma.follow.findMany({ where: { followingId: viewerId, followerId: { in: ids } }, select: { followerId: true } }),
  ]);
  const blocked = new Set(blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)));
  return new Set([...friends.map((f) => (f.requesterId === viewerId ? f.addresseeId : f.requesterId)), ...follows.map((f) => f.followerId)].filter((id) => !blocked.has(id)));
}

/** Rule 2: the ids of those people whose profile is private to this viewer (under 18, and they have not accepted the viewer). */
export async function privateProfiles(viewerId: string | null | undefined, people: { id: string; dateOfBirth?: Date | null }[]): Promise<Set<string>> {
  const young = [...new Set(people.filter((p) => p.id !== viewerId && isUnder18(p.dateOfBirth)).map((p) => p.id))];
  if (!young.length || !viewerId) return new Set(young);
  const accepted = await acceptedBy(viewerId, young);
  return new Set(young.filter((id) => !accepted.has(id)));
}

/** Prisma `where` on User for the same rule: everyone whose profile is open to this viewer. */
export function openProfileWhere(viewerId: string | null | undefined, at = new Date()): Prisma.UserWhereInput {
  const adult: Prisma.UserWhereInput[] = [{ dateOfBirth: null }, { dateOfBirth: { lte: eighteenYearsAgo(at) } }, { dateOfBirth: { gt: at } }];
  if (!viewerId) return { OR: adult };
  return {
    OR: [
      ...adult,
      { id: viewerId },
      {
        blocksMade: { none: { blockedId: viewerId } },
        blocksReceived: { none: { blockerId: viewerId } },
        OR: [
          { following: { some: { followingId: viewerId } } },
          { connectionsSent: { some: { addresseeId: viewerId, status: 'ACCEPTED' } } },
          { connectionsReceived: { some: { requesterId: viewerId, status: 'ACCEPTED' } } },
        ],
      },
    ],
  };
}
/** Someone is 18 when born on or before the same calendar day 18 years ago. */
function eighteenYearsAgo(at: Date) {
  return new Date(Date.UTC(at.getUTCFullYear() - ADULT_AGE, at.getUTCMonth(), at.getUTCDate(), 23, 59, 59, 999));
}

async function youngOnes(a: string, b: string): Promise<[boolean, boolean]> {
  const rows = await prisma.user.findMany({ where: { id: { in: [a, b] } }, select: { id: true, dateOfBirth: true } });
  const of = (id: string) => isUnder18(rows.find((r) => r.id === id)?.dateOfBirth ?? null);
  return [of(a), of(b)];
}

/**
 * Whether two members may share a one-to-one space (a two-player session, a Match Finder match): always,
 * unless exactly one of them is under 18 and has not accepted the other.
 */
export async function mayPrivatelyInteract(a: string, b: string) {
  const [youngA, youngB] = await youngOnes(a, b);
  if (youngA === youngB) return true;
  return youngA ? (await acceptedBy(b, [a])).has(a) : (await acceptedBy(a, [b])).has(b);
}

/**
 * Rule 3: whether `from` may write to `to` in private. A young person may always write; an adult may write
 * to someone under 18 only while that person follows them or is their friend.
 */
export async function mayPrivatelyMessage(from: string, to: string) {
  const [fromYoung, toYoung] = await youngOnes(from, to);
  if (fromYoung || !toYoung) return true;
  return (await acceptedBy(from, [to])).has(to);
}

/** Whether a member is inside the pause after a change of category (for checks on the other member). */
export async function userInAgeCooldown(userId: string) {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { ageCategoryChangedAt: true } });
  return inAgeCategoryCooldown(row?.ageCategoryChangedAt);
}

/**
 * How a new private chat between two members would start: ACCEPTED (they can write at once), PENDING (a
 * message request the other member answers), or null when `from` may not start one. Friends always may;
 * otherwise both must follow each other, except that one follow is enough from a young person: following an
 * adult opens the chat to both of them.
 */
export async function privateChatStatus(from: string, to: string): Promise<'ACCEPTED' | 'PENDING' | null> {
  const [[fromYoung, toYoung], friend, follows] = await Promise.all([
    youngOnes(from, to),
    prisma.connection.count({ where: { status: 'ACCEPTED', OR: [{ requesterId: from, addresseeId: to }, { requesterId: to, addresseeId: from }] } }),
    prisma.follow.findMany({ where: { OR: [{ followerId: from, followingId: to }, { followerId: to, followingId: from }] }, select: { followerId: true } }),
  ]);
  if (friend) return 'ACCEPTED';
  const followedBy = (id: string) => follows.some((f) => f.followerId === id);
  if (toYoung && !fromYoung) return followedBy(to) ? 'ACCEPTED' : null;
  if (fromYoung && !toYoung) return followedBy(from) ? 'PENDING' : null;
  return follows.length === 2 ? 'PENDING' : null;
}

/* ------------------------------ Names in lists ------------------------------ */

/** Who is looking at a list of people: someone signed in, or a visitor without an account. */
export type ViewerGroup = 'MEMBER' | 'VISITOR';
export async function viewerGroup(viewerId: string | null | undefined): Promise<ViewerGroup> {
  return viewerId ? 'MEMBER' : 'VISITOR';
}

/** Members see everyone by name, whatever their age. Visitors without an account are never given the name of someone under 18. */
export function appearsTo(viewer: ViewerGroup, subjectDob: Date | string | null | undefined) {
  return viewer === 'MEMBER' || !isUnder18(subjectDob ?? null);
}

/**
 * Prisma `where` on User matching appearsTo(). Uses the `OR` key for visitors: wrap it in `AND: [...]` next to any
 * other `OR`. Never an empty filter: Prisma drops one inside an `OR`, which would match nobody instead of everybody.
 */
export function appearsToWhere(viewer: ViewerGroup, at = new Date()): Prisma.UserWhereInput {
  return viewer === 'MEMBER' ? { id: { not: '' } } : openProfileWhere(null, at);
}

/** The roles an account holds, as isTeamAccount() needs them. */
export const TEAM_ROLES = { adminRole: { select: { scope: true } }, extraRoles: { select: { role: { select: { scope: true } } } } } as const;
export type WithTeamRoles = { role?: string | null; adminRole: { scope: string } | null; extraRoles: { role: { scope: string } }[] };

/**
 * Enhakkore's own team: the owner and staff. A partner account (an outside business: every role it holds is
 * limited to its own listings) is an ordinary member here.
 */
export function isTeamAccount(user: WithTeamRoles): boolean {
  if (user.role !== 'STAFF') return user.role === 'ADMIN';
  const roles = [user.adminRole, ...user.extraRoles.map((item) => item.role)].filter((role) => role !== null);
  return roles.length === 0 || roles.some((role) => role.scope !== 'OWN');
}

export async function isStaffAccount(userId: string | null | undefined) {
  if (!userId) return false;
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true, ...TEAM_ROLES } });
  // A deleted account is never the team (B3), also when it was deleted before deletion removed the staff type.
  return !!row && row.status !== 'DELETED' && isTeamAccount(row);
}

/** A member the team approved as an organiser after checking their identity. */
export async function isVerifiedOrganiser(userId: string | null | undefined) {
  if (!userId) return false;
  // A deleted account is no longer an approved host (B3).
  if ((await prisma.user.count({ where: { id: userId, status: 'DELETED' } })) > 0) return false;
  return (await prisma.organiserApplication.count({ where: { userId, status: 'APPROVED', identityCheckedAt: { not: null } } })) > 0;
}

/** An official, seeded or team-made community, group or study group (its host is never missing). */
export async function communityIsTeamRun(c: { official?: boolean | null; createdById?: string | null }) {
  if (c.official || !c.createdById) return true;
  return isStaffAccount(c.createdById);
}

/** An activity made by the team, or run by staff or a verified organiser. */
export async function activityIsTeamRun(a: { source?: string | null; organiserUserId?: string | null; createdById?: string | null }) {
  if (a.source === 'ADMIN') return true;
  const owner = a.organiserUserId ?? a.createdById;
  if (!owner) return true;
  return (await isStaffAccount(owner)) || (await isVerifiedOrganiser(owner));
}

/** Shown when joining a space whose host has gone waits for the safety team. */
export const SPACE_PAUSED = 'This group is not taking new members right now.';

/**
 * Member-run spaces are open to every age (rule 4). Joining is refused only when the host does not exist,
 * and waits for the safety team (403 space_paused) when a host under 16 deleted their account and nobody
 * is looking after the space (services/spaceAge.ts).
 */
export async function assertSpaceAdmits(hostId: string | null | undefined, joinerId: string, refuse: () => Error = memberUnavailable, space?: SpaceRef) {
  if (!hostId || hostId === joinerId) return;
  const host = await spaceCategory(hostId, space);
  if (host.hostMissing) throw refuse();
  if (host.paused) throw new ApiError(403, SPACE_PAUSED, 'space_paused');
}

/** Non-throwing assertSpaceAdmits (for filtering invitations and lists). */
export async function spaceAdmits(hostId: string | null | undefined, joinerId: string, space?: SpaceRef) {
  try {
    await assertSpaceAdmits(hostId, joinerId, memberUnavailable, space);
    return true;
  } catch {
    return false;
  }
}

/** The host of a member-run activity, or null for one the team or a verified organiser runs. */
export async function activitySpaceHost(a: { source?: string | null; organiserUserId?: string | null; createdById?: string | null }) {
  return (await activityIsTeamRun(a)) ? null : a.organiserUserId ?? a.createdById ?? null;
}

/** The creator of a member-run community, group or study group, or null for an official, seeded or team-made one. */
export async function communitySpaceHost(c: { official?: boolean | null; createdById?: string | null }) {
  return (await communityIsTeamRun(c)) ? null : c.createdById ?? null;
}

/**
 * Whether the team, staff or a verified organiser runs a chat's listing: official or staff-created communities,
 * their activities, and events and tournaments. The organiser of such a chat sees hidden profiles by name;
 * the host of a member-run one does not.
 */
export async function subjectIsTeamRun(subjectType: string, subjectId: string): Promise<boolean> {
  if (subjectType === 'EVENT' || subjectType === 'TOURNAMENT') return true;
  if (subjectType === 'ACTIVITY') {
    const a = await prisma.activity.findUnique({ where: { id: subjectId }, select: { source: true, organiserUserId: true, createdById: true } });
    return !!a && (await activityIsTeamRun(a));
  }
  if (subjectType === 'COMMUNITY') {
    const c = await prisma.community.findUnique({ where: { id: subjectId }, select: { official: true, createdById: true } });
    return !!c && (await communityIsTeamRun(c));
  }
  return false;
}

/* ------------------------------- Age limits ------------------------------- */

/**
 * Refuses a place at something with an age limit to members under it, or
 * without a valid date of birth. Every member is at least MINIMUM_AGE, so a
 * lower limit ("5+") asks nobody for anything.
 */
export async function assertOldEnough(minAge: number, userId: string, what: string) {
  if (minAge <= MINIMUM_AGE) return;
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { dateOfBirth: true } });
  const age = ageGroup(me?.dateOfBirth ?? null) === 'UNKNOWN' ? null : ageFrom(me!.dateOfBirth!);
  if (age === null) throw new ApiError(403, `This ${what} is for ages ${minAge}+ only. Add your date of birth in your profile first.`, 'dob_required');
  if (age < minAge) throw new ApiError(403, `This ${what} is for ages ${minAge}+ only.`, 'age_restricted');
}

/** The age an event is limited to when it is for adults (18 or more), or 0. Any lower limit is for information, as before. */
export function adultEventAge(event: { ageRestriction: string | null; category?: { kind: string; slug: string } | null; subcategory?: { kind: string; slug: string } | null }): number {
  const minAge = eventMinAge(event.ageRestriction, event.category, event.subcategory);
  return minAge >= ADULT_AGE ? minAge : 0;
}
const AGE_CATEGORY = { select: { kind: true, slug: true } } as const;
export async function eventAgeLimit(eventId: string): Promise<number> {
  return adultEventAge(await prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { ageRestriction: true, category: AGE_CATEGORY, subcategory: AGE_CATEGORY } }));
}

/** Registering for an event for adults: only from an account whose date of birth shows the age. A guest's age is not known, so guests sign in first. */
export async function assertMayRegisterForEvent(eventId: string, userId: string | null | undefined): Promise<void> {
  const minAge = await eventAgeLimit(eventId);
  if (!minAge) return;
  if (!userId) throw new ApiError(401, `This event is for ages ${minAge}+ only. Sign in (or create a free account) to register.`, 'sign_in_required');
  await assertOldEnough(minAge, userId, 'event');
}

/** For staff confirming a registration by hand. One made by a guest before this rule has no account to check: the team decides at the door. */
export async function oldEnoughForEvent(eventId: string, userId: string | null): Promise<boolean> {
  if (!userId) return true;
  try {
    await assertMayRegisterForEvent(eventId, userId);
    return true;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}

/** The youngest age an activity accepts: what its host set, or 18 for parties and nights out. */
export async function activityAgeLimit(activity: { eligibility: string | null; categoryId: string | null }): Promise<number> {
  const category = activity.categoryId ? await prisma.category.findUnique({ where: { id: activity.categoryId }, select: { kind: true, slug: true } }) : null;
  return activityMinAge(activity.eligibility, category);
}
