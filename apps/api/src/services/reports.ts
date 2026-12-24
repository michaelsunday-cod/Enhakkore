import { shortenText } from '@enhakkore/shared';
import { prisma } from '../lib/prisma';
import { notifyStaff } from './notifications';
import { isMinor } from './social';

/* ----------------------------- A-2: staff alerts ----------------------------- */

const ABOUT: Record<string, string> = {
  USER: 'a member',
  DIRECT_MESSAGE: 'a private message',
  DIRECT_CONVERSATION: 'a private conversation',
  MESSAGE: 'a chat message',
  PLACE: 'a place',
  STORY: 'a story',
  EVENT: 'an event',
  ACTIVITY: 'an activity',
  REVIEW: 'a review',
  COMMUNITY: 'a community',
  TRIP: 'a trip',
  GATHERING: 'a Social & Nightlife experience',
};
const MESSAGE_TYPES = new Set(['DIRECT_MESSAGE', 'DIRECT_CONVERSATION', 'MESSAGE']);

/** Approved urgent reasons: harassment, hate or violence (threats count as violence). */
export const URGENT_REASON = /harass|hate|violen|threat/i;

export interface NewReport { id: string; targetType: string; reason: string; reporterId: string | null }

/**
 * Tells the people who can act on a new report (A-2), in the bell and on their phone. The Owner always hears.
 * Urgent when the reason is harassment, hate or violence, or a member under 18 is involved (the reporter or
 * the member reported). The alert names neither the reporter nor what was written. A failure is logged and
 * never undoes the report.
 */
export async function alertNewReport(report: NewReport, options: { subjectUserId?: string | null; permissions?: string[]; link?: string } = {}) {
  try {
    const people = [report.reporterId, options.subjectUserId].filter((id): id is string => !!id);
    const ages = people.length ? await prisma.user.findMany({ where: { id: { in: people } }, select: { dateOfBirth: true } }) : [];
    const urgent = URGENT_REASON.test(report.reason) || ages.some((person) => isMinor(person.dateOfBirth));
    const about = ABOUT[report.targetType] ?? 'something on Enhakkore';
    const isMessage = MESSAGE_TYPES.has(report.targetType);
    const permissions = options.permissions ?? [isMessage ? 'messages.view' : 'reviews.view'];
    const input = {
      type: 'SYSTEM_ALERT',
      title: `${urgent ? 'Urgent report' : 'New report'} about ${about}`,
      body: `Reason given: ${shortenText(report.reason, 80)}. Open it to review.`,
      link: options.link ?? (isMessage ? '/admin/messages' : '/admin/moderation'),
      dedupeKey: `report-new:${report.id}`,
    } as const;
    // Same key for everyone: a person with two of the rights still gets one alert.
    for (const permission of permissions) await notifyStaff(permission, input);
  } catch (error) {
    console.error(`[reports] staff alert failed for report ${report.id}: ${(error as Error).message}`);
  }
}
