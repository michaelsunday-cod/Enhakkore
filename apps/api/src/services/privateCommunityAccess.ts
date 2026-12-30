import { hasPermission } from '@enhakkore/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { AuthUser } from '../middleware/auth';

/**
 * Who may see inside a PRIVATE community: its announcements, team, groups and activities.
 *
 * - Its own ACTIVE members, and the Enhakkore team that looks after communities.
 * - A group inside a PRIVATE community is as closed as the community: the group's own members
 *   and the community's members see it. A PRIVATE group is only for its own members.
 * - Pending, declined, removed and former members, other members and signed-out visitors see the
 *   community's name and basics only, so that they can still join with an invitation or password.
 *
 * Every other access type (FREE, APPROVAL, PAID) is not affected.
 *
 * Lists that are cached for everyone must be asked for with no viewer.
 */
export type PrivateViewer = Pick<AuthUser, 'id' | 'permissions' | 'scope'> | null | undefined;

/** Team members trusted with all communities (never a partner role limited to its own listings). */
function communityTeam(viewer: PrivateViewer): boolean {
  return !!viewer && viewer.scope !== 'OWN' && hasPermission(viewer.permissions, 'communities.edit');
}

const notPrivate = { accessType: { not: 'PRIVATE' } } satisfies Prisma.CommunityWhereInput;
const memberOf = (userId: string) => ({ members: { some: { userId, status: 'ACTIVE' } } }) satisfies Prisma.CommunityWhereInput;

/** Communities and groups whose inside `viewer` may see. */
export function communityInsideWhere(viewer: PrivateViewer): Prisma.CommunityWhereInput {
  if (communityTeam(viewer)) return {};
  return {
    OR: [
      { ...notPrivate, OR: [{ parentId: null }, { parent: notPrivate }] },
      ...(viewer ? [memberOf(viewer.id), { ...notPrivate, parent: memberOf(viewer.id) }] : []),
    ],
  };
}

/** Communities and groups `viewer` may find in a list: everything but the groups inside a PRIVATE community they are not in. */
export function communityListedWhere(viewer: PrivateViewer): Prisma.CommunityWhereInput {
  if (communityTeam(viewer)) return {};
  return { OR: [{ parentId: null }, { parent: notPrivate }, ...(viewer ? [memberOf(viewer.id), { parent: memberOf(viewer.id) }] : [])] };
}

/** Activities `viewer` may see: those outside private communities, those of private communities they are in, and their own. */
export function activityAccessWhere(viewer: PrivateViewer): Prisma.ActivityWhereInput {
  if (communityTeam(viewer) || (viewer && viewer.scope !== 'OWN' && hasPermission(viewer.permissions, 'activities.view'))) return {};
  return {
    OR: [
      { communityId: null },
      { community: communityInsideWhere(viewer) },
      ...(viewer ? [{ organiserUserId: viewer.id }, { createdById: viewer.id }] : []),
    ],
  };
}

export async function maySeeInside(communityId: string, viewer: PrivateViewer): Promise<boolean> {
  return (await prisma.community.count({ where: { id: communityId, AND: [communityInsideWhere(viewer)] } })) > 0;
}

export async function maySeeActivity(activityId: string, viewer: PrivateViewer): Promise<boolean> {
  return (await prisma.activity.count({ where: { id: activityId, AND: [activityAccessWhere(viewer)] } })) > 0;
}
