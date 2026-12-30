import type { Request } from 'express';
import { z } from 'zod';
import { type HostContext, type HostOption, LARGE_ACTIVITY, activityWatch, hostAge, hostDecision, isAdultsOnlyCategory, otherOption } from '@enhakkore/shared';
import { ApiError } from '../lib/http';
import { prisma } from '../lib/prisma';
import { can } from '../middleware/auth';
import { organiserSections } from '../routes/hosting';
import { allBuilderOptions } from './builderSettings';

/**
 * Publishing an activity. The policy (hostDecision in the shared package):
 * anyone can publish straight away, whatever the price, size or category. The
 * team is told, with what to look at, and moderates what is live. Every way of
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

/** The price of a paid activity, for the older forms. It goes live at once, so without a price it would be listed as free. */
export const paidPriceShape = {
  /** Smallest unit of the currency, as everywhere else. */
  price: z.number().int().min(0).max(100_000_000).optional().nullable(),
  currency: z.string().length(3).default('TZS'),
};
export function requirePaidPrice(value: { paid: boolean; price?: number | null }, ctx: z.RefinementCtx): void {
  if (value.paid && !value.price) ctx.addIssue({ code: 'custom', path: ['price'], message: 'Enter the price, so people see what it costs before they join.' });
}

export interface PublishCheck {
  /** What the team should look at once it is live (empty: nothing in particular). It never delays publishing. */
  watch: string[];
  /** The age limit this kind of listing always carries, for example "18+". */
  ageLimit: string | null;
}

/**
 * The same answer the hosting builder gives, for forms that only know a category
 * and create an activity. Throws when the category is not offered, when it is an
 * event category (events have their own form and their own checks), or when the
 * host is not old enough for an adults-only kind.
 */
export async function publishCheck(req: Request, listing: { categoryId: string | null; paid: boolean; capacity: number | null }, saved = false): Promise<PublishCheck> {
  const [ctx, category, all] = await Promise.all([
    hostContext(req),
    listing.categoryId ? prisma.category.findUnique({ where: { id: listing.categoryId }, select: { kind: true, slug: true, hostable: true, status: true, requiresReview: true } }) : null,
    allBuilderOptions(),
  ]);
  if (listing.categoryId && !category) throw ApiError.badRequest('Choose a category from the list.');
  if (category?.kind === 'EVENT') {
    // A new one belongs in the event form. One saved before events had their own form may still go live from here,
    // but only when the event form would have published it straight away too.
    const eventForm = () => ApiError.unprocessable('This is an event. Create it with the event form in Host & Organise, so it gets the usual event checks.', 'use_event_form');
    if (!saved || category.requiresReview) throw eventForm();
    const named = all.filter((option) => option.destination === 'EVENT' && option.categorySlugs?.some((slug) => category.slug === slug || category.slug.startsWith(`${slug}--`)));
    const strict = (named.length ? named : [otherOption('EVENT')]).map((option) => hostDecision({ ...option, adultsOnly: option.adultsOnly || isAdultsOnlyCategory(category) }, ctx, { paid: listing.paid, capacity: listing.capacity }));
    if (strict.some((decision) => !decision.allowed || decision.review)) throw eventForm();
  }
  const notOpen = () => ApiError.unprocessable('That kind of listing is not open for hosting right now.');
  if (category && (!category.hostable || category.status !== 'PUBLISHED')) throw notOpen();

  const filed = category ? all.filter((option) => option.destination === 'ACTIVITY' && option.destination === category.kind && option.categorySlugs?.includes(category.slug)) : [];
  const open = filed.filter((option) => option.enabled);
  if (filed.length && !open.length) throw notOpen();
  const kinds: HostOption[] = (open.length ? open : [otherOption('ACTIVITY')]).map((option) => ({ ...option, adultsOnly: option.adultsOnly || isAdultsOnlyCategory(category) }));

  // A category can belong to several kinds of listing. The form does not say which one, so any kind this host may use will do.
  const request = { paid: listing.paid, capacity: listing.capacity };
  const answers = kinds.map((option) => ({ option, decision: hostDecision(option, ctx, request) }));
  const possible = answers.filter((answer) => answer.decision.allowed).map((answer) => answer.option);
  if (!possible.length) {
    const refused = answers[0]!.decision;
    throw ApiError.forbidden(refused.allowed ? undefined : refused.reason);
  }
  const minAge = Math.max(0, ...possible.map(hostAge));
  return {
    watch: [...new Set(possible.flatMap((option) => activityWatch(option, ctx, request, !!category?.requiresReview)))],
    ageLimit: minAge ? `${minAge}+` : null,
  };
}

/**
 * For places that take the category from somewhere else (a group's activities,
 * Social & Nightlife): the age rule and what the team should look at, without
 * asking whether the category is offered in the hosting forms.
 */
export async function ageAndWatch(req: Request, listing: { categoryId: string | null; paid: boolean; capacity: number | null }): Promise<PublishCheck> {
  const [ctx, category] = await Promise.all([
    hostContext(req),
    listing.categoryId ? prisma.category.findUnique({ where: { id: listing.categoryId }, select: { kind: true, slug: true, requiresReview: true } }) : null,
  ]);
  const option: HostOption = { ...otherOption('ACTIVITY'), adultsOnly: isAdultsOnlyCategory(category) };
  const decision = hostDecision(option, ctx, listing);
  if (!decision.allowed) throw ApiError.forbidden(decision.reason);
  return { watch: activityWatch(option, ctx, listing, !!category?.requiresReview), ageLimit: option.adultsOnly ? '18+' : null };
}

/** An edit that takes a member's activity past the size the team wants to look at. The edit is made; the team is told. */
export function growsLarge(req: Request, before: number | null, after: number | null | undefined): boolean {
  if (!after || after <= LARGE_ACTIVITY || can(req, 'activities.publish')) return false;
  return before === null || before <= LARGE_ACTIVITY;
}
