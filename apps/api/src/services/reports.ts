import type { Request } from 'express';
import { ApiError } from '../lib/http';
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

export interface NewReport { id: string; targetType: string; targetId: string; reason: string; reporterId: string | null }

/**
 * Tells the people who can act on a new report (A-2), in the bell and on their phone. The Owner always hears.
 * Urgent when the reason is harassment, hate or violence, or a member under 18 is involved (the reporter or
 * the member reported). The alert names neither the reporter nor what was written. A failure is logged and
 * never undoes the report.
 */
export async function alertNewReport(report: NewReport, options: { subjectUserId?: string | null; permissions?: string[]; links?: Record<string, string> } = {}) {
  try {
    const subjects = [options.subjectUserId, ...((await reportSubjects([report])).get(report.id) ?? [])].filter((id): id is string => !!id);
    const people = [report.reporterId, ...subjects].filter((id): id is string => !!id);
    const ages = people.length ? await prisma.user.findMany({ where: { id: { in: people } }, select: { dateOfBirth: true } }) : [];
    const urgent = URGENT_REASON.test(report.reason) || ages.some((person) => isMinor(person.dateOfBirth));
    const about = ABOUT[report.targetType] ?? 'something on Enhakkore';
    const isMessage = MESSAGE_TYPES.has(report.targetType);
    const permissions = options.permissions ?? [isMessage ? 'messages.view' : 'reviews.view'];
    const input = {
      type: 'SYSTEM_ALERT',
      title: `${urgent ? 'Urgent report' : 'New report'} about ${about}`,
      // Generic: the reporter's own words stay in the report, seen only by those who open it with the right
      // permission. Alerts are also pushed to phones and shown on lock screens.
      body: 'A member sent a report. Open it to review.',
      dedupeKey: `report-new:${report.id}`,
    } as const;
    // Same key for everyone: a person with two of the rights still gets one alert.
    for (const permission of permissions) {
      const link = options.links?.[permission] ?? (isMessage ? '/admin/messages' : '/admin/moderation');
      // Each group is told even if telling another one failed. Whoever the report is about does not get the alert.
      await notifyStaff(permission, { ...input, link }, { exceptIds: subjects }).catch((error) => console.error(`[reports] staff alert (${permission}) failed for report ${report.id}: ${(error as Error).message}`));
    }
  } catch (error) {
    console.error(`[reports] staff alert failed for report ${report.id}: ${(error as Error).message}`);
  }
}

/* --------------------------- Whom a report is about --------------------------- */

type ReportRow = { id: string; reason: string; reporterId: string | null; targetType: string; targetId: string };

/**
 * The people each report is about: the member reported, the author of the message, the other member of a
 * private conversation, the author of a review or story, or whoever runs the listing or community. Listings the team made itself are about nobody.
 */
async function reportSubjects(rows: ReportRow[]): Promise<Map<string, string[]>> {
  const of = (...types: string[]) => [...new Set(rows.filter((r) => types.includes(r.targetType)).map((r) => r.targetId))];
  const about = new Map<string, string[]>();
  const add = (types: string[], id: string, ...people: (string | null | undefined)[]) => {
    for (const type of types) about.set(`${type}:${id}`, [...(about.get(`${type}:${id}`) ?? []), ...people.filter((person): person is string => !!person)]);
  };
  const load = async <T>(types: string[], find: (ids: string[]) => Promise<T[]>, each: (row: T) => void) => {
    const ids = of(...types);
    if (ids.length) (await find(ids)).forEach(each);
  };
  const MESSAGES = ['DIRECT_MESSAGE', 'MESSAGE'];
  await Promise.all([
    load(MESSAGES, (ids) => prisma.message.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } }), (m) => add(MESSAGES, m.id, m.userId)),
    load(['DIRECT_CONVERSATION'], (ids) => prisma.conversationMember.findMany({ where: { conversationId: { in: ids } }, select: { conversationId: true, userId: true } }), (m) => add(['DIRECT_CONVERSATION'], m.conversationId, m.userId)),
    load(['GATHERING'], (ids) => prisma.gathering.findMany({ where: { id: { in: ids } }, select: { id: true, hostId: true } }), (g) => add(['GATHERING'], g.id, g.hostId)),
    load(['ACTIVITY'], (ids) => prisma.activity.findMany({ where: { id: { in: ids } }, select: { id: true, organiserUserId: true } }), (a) => add(['ACTIVITY'], a.id, a.organiserUserId)),
    load(['EVENT'], (ids) => prisma.event.findMany({ where: { id: { in: ids } }, select: { id: true, managerId: true, createdById: true, builderKey: true } }), (e) => add(['EVENT'], e.id, e.managerId, e.builderKey ? e.createdById : null)),
    load(['COMMUNITY'], (ids) => prisma.communityMember.findMany({ where: { communityId: { in: ids }, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN'] } }, select: { communityId: true, userId: true } }), (m) => add(['COMMUNITY'], m.communityId, m.userId)),
    load(['REVIEW'], (ids) => prisma.placeReview.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } }), (v) => add(['REVIEW'], v.id, v.userId)),
    load(['REVIEW'], (ids) => prisma.review.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } }), (v) => add(['REVIEW'], v.id, v.userId)),
    load(['STORY'], (ids) => prisma.story.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true } }), (v) => add(['STORY'], v.id, v.userId)),
    load(['PLACE'], (ids) => prisma.place.findMany({ where: { id: { in: ids } }, select: { id: true, managerId: true } }), (v) => add(['PLACE'], v.id, v.managerId)),
    load(['TRIP'], (ids) => prisma.trip.findMany({ where: { id: { in: ids } }, select: { id: true, organizer: { select: { userId: true } } } }), (v) => add(['TRIP'], v.id, v.organizer?.userId)),
  ]);
  return new Map(rows.map((r) => [r.id, r.targetType === 'USER' ? [r.targetId] : (about.get(`${r.targetType}:${r.targetId}`) ?? []).filter((id) => r.targetType !== 'DIRECT_CONVERSATION' || id !== r.reporterId)]));
}

/**
 * Every report still to be handled that this person may see, in the order to handle them: urgent ones first, by
 * the rule of the alert (the reason, or a member under 18 involved), then the oldest.
 */
export async function reportQueue(req: Request): Promise<{ ids: string[]; urgent: Set<string> }> {
  const rows = await prisma.report.findMany({ where: { status: { in: ['OPEN', 'REVIEWING'] } }, orderBy: { createdAt: 'asc' }, select: { id: true, reason: true, reporterId: true, targetType: true, targetId: true } });
  const subjects = await reportSubjects(rows);
  const mine = rows.filter((r) => req.auth!.role === 'ADMIN' || !subjects.get(r.id)?.includes(req.auth!.id));
  const people = (r: ReportRow) => [r.reporterId, ...(subjects.get(r.id) ?? [])].filter((id): id is string => !!id);
  const ids = [...new Set(mine.flatMap(people))];
  const minors = new Set((ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, dateOfBirth: true } }) : []).filter((u) => isMinor(u.dateOfBirth)).map((u) => u.id));
  const urgent = new Set(mine.filter((r) => URGENT_REASON.test(r.reason) || people(r).some((id) => minors.has(id))).map((r) => r.id));
  return { ids: [...mine.filter((r) => urgent.has(r.id)), ...mine.filter((r) => !urgent.has(r.id))].map((r) => r.id), urgent };
}

/**
 * Nobody judges a report about themselves. A team member does not see one about them or something they host,
 * and cannot open or close it. The owner sees every report: there is nobody above them to pass it to.
 */
export async function withoutOwnReports<T extends ReportRow>(req: Request, rows: T[]): Promise<T[]> {
  if (req.auth!.role === 'ADMIN') return rows;
  const subjects = await reportSubjects(rows);
  return rows.filter((r) => !subjects.get(r.id)?.includes(req.auth!.id));
}
export async function assertNotOwnReport(req: Request, report: ReportRow): Promise<void> {
  if (!(await withoutOwnReports(req, [report])).length) throw ApiError.forbidden('This report is about you or something you host, so someone else on the team has to handle it.');
}
