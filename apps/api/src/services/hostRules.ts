import type { Request } from 'express';
import { type HostContext, type HostOption, LARGE_ACTIVITY, hostDecision, otherOption } from '@enhakkore/shared';
import { ApiError } from '../lib/http';
import { prisma } from '../lib/prisma';
import { can } from '../middleware/auth';
import { organiserSections } from '../routes/hosting';
import { allBuilderOptions } from './builderSettings';

/**
 * Who may publish an activity and whether the team checks it first. The policy
 * (hostDecision in the shared package): members publish straight away; only paid
 * or large activities, and kinds the team marked, wait for a check. Every way of
 * publishing an activity asks here, so they all give the same answer.
 */

function ageFrom(dob: Date | null): number | null {
  if (!dob) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

export async function hostContext(req: Request): Promise<HostContext & { organizerId: string | null }> {
  const userId = req.auth!.id;
  const [user, organizer, sections] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { dateOfBirth: true, status: true } }),
    prisma.organizer.findUnique({ where: { userId }, select: { id: true, verificationStatus: true } }),
    organiserSections(userId),
  ]);
  if (user.status !== 'ACTIVE') throw ApiError.forbidden('Your account cannot host right now.');
  return {
    canPublishEvents: can(req, 'events.publish'),
    canPublishActivities: can(req, 'activities.publish'),
    verifiedOrganizer: organizer?.verificationStatus === 'VERIFIED',
    approvedOrganiser: sections.length > 0,
    age: ageFrom(user.dateOfBirth),
    organizerId: organizer?.verificationStatus === 'VERIFIED' ? organizer.id : null,
  };
}

export interface PublishCheck {
  review: boolean;
  /** Why the team checks it first, in words for the host. */
  why: string | null;
  /** The age limit this kind of listing always carries, for example "18+". */
  ageLimit: string | null;
}

/**
 * The same answer the hosting builder gives, for forms that only know a category.
 * Throws when this member may not publish that kind of listing at all.
 */
export async function publishCheck(req: Request, listing: { categoryId: string | null; paid: boolean; capacity: number | null }): Promise<PublishCheck> {
  const [ctx, category, all] = await Promise.all([
    hostContext(req),
    listing.categoryId ? prisma.category.findUnique({ where: { id: listing.categoryId }, select: { kind: true, slug: true, hostable: true, status: true, requiresReview: true } }) : null,
    allBuilderOptions(),
  ]);
  if (listing.categoryId && !category) throw ApiError.badRequest('Choose a category from the list.');
  const notOpen = () => ApiError.unprocessable('That kind of listing is not open for hosting right now.');
  if (category && (!category.hostable || category.status !== 'PUBLISHED')) throw notOpen();

  const destination = category?.kind === 'EVENT' ? 'EVENT' : 'ACTIVITY';
  const filed = category ? all.filter((option) => option.destination === destination && option.categorySlugs?.includes(category.slug)) : [];
  const open = filed.filter((option) => option.enabled);
  if (filed.length && !open.length) throw notOpen();
  const kinds: HostOption[] = open.length ? open : [otherOption(destination)];

  // A category can belong to several kinds of listing. The form does not say which one, so the careful answer counts.
  const answers = kinds.map((option) => ({ option, decision: hostDecision(option, ctx, { paid: listing.paid, capacity: listing.capacity }) }));
  const possible = answers.filter((answer) => answer.decision.allowed);
  if (!possible.length) {
    const refused = answers[0]!.decision;
    throw ApiError.forbidden(refused.allowed ? undefined : refused.reason);
  }
  const held = possible.map((answer) => answer.decision).find((decision) => decision.allowed && decision.review);
  const minAge = Math.max(0, ...possible.map(({ option }) => (option.adultsOnly ? 18 : option.minAge ?? 0)));
  return {
    review: !!held || !!category?.requiresReview,
    why: (held?.allowed && held.why) || (category?.requiresReview ? 'Listings in this category are checked by the team before they go live.' : null),
    ageLimit: minAge ? `${minAge}+` : null,
  };
}

/**
 * Raising the places of a listing that went live without a check past the size
 * the team checks. Otherwise publishing small and editing it later would be a way
 * around that check. A listing without a limit, or already checked, is not concerned.
 */
export function raisesPastCheck(req: Request, activity: { capacity: number | null; reviewLevel: string }, capacity: number | null | undefined): boolean {
  if (!capacity || capacity <= LARGE_ACTIVITY || activity.reviewLevel === 'ENHANCED' || can(req, 'activities.publish')) return false;
  return activity.capacity !== null && activity.capacity <= LARGE_ACTIVITY;
}
