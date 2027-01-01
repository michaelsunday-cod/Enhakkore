import { ageGroup } from '@enhakkore/shared';
import { prisma } from '../lib/prisma';

/**
 * Member-run spaces whose young host deleted their account (Repair 4 Part B, B2).
 *
 * Spaces are open to every age, so nobody loses a place and nothing is hidden. But a space a child under 16
 * was running, with nobody looking after it now, takes no new members until the safety team has looked at it
 * (Admin → Date-of-birth reviews → Spaces without a host):
 *
 *  - At deletion only whether the host was under 16 is recorded (PlatformSetting
 *    `ageSafety.deletedHost:<id>`), never the date of birth, which is erased.
 *  - Each such space gets a record (`ageSafety.space:<TYPE>:<id>`) and the team gets one notice per space.
 *
 * A record made before 1 January 2027 may also name people whose messages were hidden while the space waited
 * for its review; those stay hidden until the team shows them (gapHiddenWhere). New records never do.
 */

export type SpaceType = 'COMMUNITY' | 'ACTIVITY' | 'GATHERING' | 'GAMING_GROUP' | 'GAMING_SESSION' | 'GAME_INVITE';
export type SpaceRef = { type: SpaceType; id: string };
export const SPACE_TYPES: SpaceType[] = ['COMMUNITY', 'ACTIVITY', 'GATHERING', 'GAMING_GROUP', 'GAMING_SESSION', 'GAME_INVITE'];
export const isSpaceType = (value: string | null | undefined): value is SpaceType => !!value && (SPACE_TYPES as string[]).includes(value);

export interface SpaceRecord {
  category: 'UNDER16';
  hostId: string;
  hostGoneAt: string;
  /** Older records only: people whose messages since the host left wait for the team's decision. */
  gapAuthorIds: string[];
  reviewedAt?: string | null;
  reviewedById?: string | null;
  /** The team chose to show those messages again. */
  gapVisible?: boolean;
}

const hostKey = (hostId: string) => `ageSafety.deletedHost:${hostId}`;
const spaceKey = (space: SpaceRef) => `ageSafety.space:${space.type}:${space.id}`;
export const SPACE_KEY_PREFIX = 'ageSafety.space:';

async function readSetting(key: string) {
  return (await prisma.platformSetting.findUnique({ where: { key } }))?.value ?? null;
}
async function writeSetting(key: string, value: string) {
  await prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export async function spaceRecord(space: SpaceRef): Promise<SpaceRecord | null> {
  const raw = await readSetting(spaceKey(space));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SpaceRecord;
  } catch {
    return null;
  }
}
export async function saveSpaceRecord(space: SpaceRef, record: SpaceRecord) {
  await writeSetting(spaceKey(space), JSON.stringify(record));
}

/** Called by account deletion before the date of birth is erased: only the category is kept. */
export async function recordDeletedHost(hostId: string, dateOfBirth: Date | null) {
  await writeSetting(hostKey(hostId), ageGroup(dateOfBirth));
}

/** The people who currently take part in a space: its membership rows, and its chat seats. */
export async function activeMemberIds(space: SpaceRef): Promise<string[]> {
  const ids = new Set<string>();
  const add = (rows: { userId: string }[]) => rows.forEach((row) => ids.add(row.userId));
  switch (space.type) {
    case 'COMMUNITY': add(await prisma.communityMember.findMany({ where: { communityId: space.id, status: 'ACTIVE' }, select: { userId: true } })); break;
    case 'ACTIVITY': add(await prisma.activityParticipant.findMany({ where: { activityId: space.id, status: 'APPROVED' }, select: { userId: true } })); break;
    case 'GATHERING': add(await prisma.gatheringRsvp.findMany({ where: { gatheringId: space.id, status: 'GOING' }, select: { userId: true } })); break;
    case 'GAMING_GROUP': add(await prisma.gamingGroupMember.findMany({ where: { groupId: space.id, status: 'ACTIVE' }, select: { userId: true } })); break;
    case 'GAMING_SESSION': add(await prisma.gamingSessionPlayer.findMany({ where: { sessionId: space.id }, select: { userId: true } })); break;
    case 'GAME_INVITE': add(await prisma.gameInviteResponse.findMany({ where: { inviteId: space.id, status: 'ACCEPTED' }, select: { userId: true } })); break;
  }
  const conversation = await prisma.conversation.findUnique({ where: { subjectType_subjectId: { subjectType: space.type, subjectId: space.id } }, select: { members: { where: { leftAt: null }, select: { userId: true } } } });
  if (conversation) add(conversation.members);
  return [...ids];
}

export interface SpaceCategory {
  /** No such account at all. */
  hostMissing: boolean;
  /** Joining waits for the safety team's review. */
  paused: boolean;
  record: SpaceRecord | null;
}

/** Whether a member-run space still has its host, and whether joining waits for the safety team. */
export async function spaceCategory(hostId: string, space?: SpaceRef): Promise<SpaceCategory> {
  const host = await prisma.user.findUnique({ where: { id: hostId }, select: { id: true, status: true, updatedAt: true } });
  if (!host) return { hostMissing: true, paused: false, record: null };
  if (host.status !== 'DELETED' || !space || (await readSetting(hostKey(host.id))) !== 'UNDER16') return { hostMissing: false, paused: false, record: null };
  const record = (await spaceRecord(space)) ?? (await settleSpace(space, host.id, host.updatedAt));
  return { hostMissing: false, paused: !record.reviewedAt, record };
}

/** Records a space whose young host has gone and tells the safety team. Idempotent: an existing record is returned as it is. */
export async function settleSpace(space: SpaceRef, hostId: string, hostGoneAt: Date): Promise<SpaceRecord> {
  const existing = await spaceRecord(space);
  if (existing) return existing;
  const record: SpaceRecord = { category: 'UNDER16', hostId, hostGoneAt: hostGoneAt.toISOString(), gapAuthorIds: [], reviewedAt: null };
  await saveSpaceRecord(space, record);
  const remaining = (await activeMemberIds(space)).filter((id) => id !== hostId).length;
  const name = await spaceName(space);
  const { notifyStaff } = await import('./notifications');
  // One notice per space: its name and a count only, never a child's name.
  await notifyStaff('ages.view', {
    type: 'SYSTEM_ALERT',
    title: 'A space run by a young member has no host',
    body: `The host of the ${spaceLabel(space.type)} "${name}" was under 16 and deleted their account. Joining is paused until the safety team reviews it. People still in it: ${remaining}.`,
    link: '/admin/age-reviews?tab=spaces',
  }).catch((error) => console.error('[space age] team alert failed', error instanceof Error ? error.message : error));
  return record;
}

/** The space's own name or title, for the safety team. */
export async function spaceName(space: SpaceRef): Promise<string> {
  const pick = async () => {
    switch (space.type) {
      case 'COMMUNITY': return (await prisma.community.findUnique({ where: { id: space.id }, select: { name: true } }))?.name;
      case 'ACTIVITY': return (await prisma.activity.findUnique({ where: { id: space.id }, select: { title: true } }))?.title;
      case 'GATHERING': return (await prisma.gathering.findUnique({ where: { id: space.id }, select: { title: true } }))?.title;
      case 'GAMING_GROUP': return (await prisma.gamingGroup.findUnique({ where: { id: space.id }, select: { name: true } }))?.name;
      case 'GAMING_SESSION': return (await prisma.gamingSession.findUnique({ where: { id: space.id }, select: { title: true } }))?.title;
      case 'GAME_INVITE': return null;
    }
  };
  return (await pick().catch(() => null)) ?? 'Untitled';
}

export function spaceLabel(type: SpaceType) {
  return ({ COMMUNITY: 'group', ACTIVITY: 'activity', GATHERING: 'invitation', GAMING_GROUP: 'gaming group', GAMING_SESSION: 'gaming session', GAME_INVITE: 'gaming invitation' } as const)[type];
}

/**
 * Prisma `where` (to AND into a message query) for a record made before 1 January 2027: hides, from someone
 * outside the team, the messages that record holds back until the team shows them.
 */
export function gapHiddenWhere(record: SpaceRecord | null, viewerIsTeam: boolean) {
  if (!record || viewerIsTeam || record.gapVisible || !record.gapAuthorIds.length) return null;
  return { NOT: { AND: [{ userId: { in: record.gapAuthorIds } }, { createdAt: { gt: new Date(record.hostGoneAt) } }] } };
}

/** Every member-run space a deleted under-16 host ran: settled at deletion. */
export async function settleSpacesOfDeletedHost(hostId: string, hostGoneAt = new Date()) {
  if ((await readSetting(hostKey(hostId))) !== 'UNDER16') return 0;
  const spaces = await spacesHostedBy([hostId]);
  for (const space of spaces) await settleSpace(space, hostId, hostGoneAt);
  return spaces.length;
}

/** Member-run spaces whose host is one of `hostIds` (official and team-made ones are left out). */
export async function spacesHostedBy(hostIds: string[]): Promise<(SpaceRef & { hostId: string })[]> {
  if (!hostIds.length) return [];
  const [communities, activities, gatherings, groups, sessions] = await Promise.all([
    prisma.community.findMany({ where: { createdById: { in: hostIds }, official: false }, select: { id: true, createdById: true } }),
    prisma.activity.findMany({ where: { source: { not: 'ADMIN' }, OR: [{ organiserUserId: { in: hostIds } }, { organiserUserId: null, createdById: { in: hostIds } }] }, select: { id: true, organiserUserId: true, createdById: true } }),
    prisma.gathering.findMany({ where: { hostId: { in: hostIds } }, select: { id: true, hostId: true } }),
    prisma.gamingGroup.findMany({ where: { ownerId: { in: hostIds } }, select: { id: true, ownerId: true } }),
    prisma.gamingSession.findMany({ where: { organiserId: { in: hostIds } }, select: { id: true, organiserId: true } }),
  ]);
  return [
    ...communities.map((c) => ({ type: 'COMMUNITY' as const, id: c.id, hostId: c.createdById! })),
    ...activities.map((a) => ({ type: 'ACTIVITY' as const, id: a.id, hostId: (a.organiserUserId ?? a.createdById)! })),
    ...gatherings.map((g) => ({ type: 'GATHERING' as const, id: g.id, hostId: g.hostId })),
    ...groups.map((g) => ({ type: 'GAMING_GROUP' as const, id: g.id, hostId: g.ownerId })),
    ...sessions.map((s) => ({ type: 'GAMING_SESSION' as const, id: s.id, hostId: s.organiserId })),
  ];
}

