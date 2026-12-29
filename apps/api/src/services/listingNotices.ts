import { prisma } from '../lib/prisma';
import { audience } from '../routes/host';
import { notifyMany } from './notifications';

/** What people with a place are told when the team stops something, or puts it back. Never the reason. */
export type Stop = 'suspend' | 'restore' | 'remove';
const TOLD: Record<Stop, { title: string; body: string }> = {
  suspend: { title: 'is on hold', body: 'The Enhakkore team has paused it while they look into something. Please do not travel to it until you hear from us.' },
  restore: { title: 'is back on', body: 'It is listed again. Check the time and place before you go.' },
  remove: { title: 'has been removed', body: 'The Enhakkore team removed it, so it is not going ahead on Enhakkore. If you paid the host, contact them about your money, and tell us if you need help.' },
};
const PATH = { ACTIVITY: '/activities/', EVENT: '/events/' } as const;
const LIVE = ['PUBLISHED', 'FULL', 'SOLD_OUT', 'PAUSED'];

/** The notice a change of status calls for, or null: a team member can stop something from its own page as well as from the queue. */
export function stopFor(from: string | null | undefined, to: string | null | undefined): Stop | null {
  if (!from || !to || from === to) return null;
  if (LIVE.includes(to)) return ['SUSPENDED', 'ARCHIVED'].includes(from) ? 'restore' : null;
  if (to === 'SUSPENDED') return LIVE.includes(from) ? 'suspend' : null;
  if (to === 'ARCHIVED' || to === 'REJECTED') return LIVE.includes(from) || from === 'SUSPENDED' ? 'remove' : null;
  return null;
}

/**
 * People who have a place in something the team stops (or puts back) are told, unless it is already over.
 * When it is removed their passes stop working. A failure here never undoes the decision.
 */
export async function tellParticipants(kind: 'ACTIVITY' | 'EVENT', id: string, action: Stop, alsoHost = false) {
  try {
    const row =
      kind === 'ACTIVITY'
        ? await prisma.activity.findUnique({ where: { id }, select: { title: true, slug: true, startsAt: true, endsAt: true, scheduleType: true, organiserUserId: true } })
        : await prisma.event.findUnique({ where: { id }, select: { title: true, slug: true, startsAt: true, endsAt: true, createdById: true, managerId: true } });
    if (!row) return;
    if (action === 'remove') await prisma.pass.updateMany({ where: { listingType: kind, listingId: id, status: 'VALID' }, data: { status: 'CANCELLED' } });
    const last = row.endsAt ?? row.startsAt;
    if (last && last.getTime() < Date.now()) {
      // Its own date has passed, but a repeating activity goes on, and one with dates added later has more to come.
      const goesOn = 'scheduleType' in row && ((row.scheduleType !== 'ONE_TIME' && !row.endsAt) || (await prisma.activitySession.count({ where: { activityId: id, startsAt: { gt: new Date() }, status: { not: 'CANCELLED' } } })) > 0);
      if (!goesOn) return;
    }
    const people =
      kind === 'ACTIVITY'
        ? await audience(id)
        : (await prisma.eventRegistration.findMany({ where: { eventId: id, status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] }, userId: { not: null } }, select: { userId: true } })).map((r) => r.userId!);
    const host = 'organiserUserId' in row ? row.organiserUserId : row.managerId ?? row.createdById;
    if (alsoHost && host) people.push(host);
    const told = TOLD[action];
    await notifyMany([...new Set(people)], { type: 'EVENT_CHANGE', title: `${row.title} ${told.title}`, body: told.body, link: action === 'restore' ? `${PATH[kind]}${row.slug}` : '/account' });
  } catch (error) {
    console.error(`[moderation] participants of ${kind} ${id} not told: ${error instanceof Error ? error.name : 'error'}`);
  }
}

/** The same for a Social & Nightlife experience: everyone going, perhaps going, or waiting for an answer. */
export async function tellGuests(gathering: { id: string; title: string; slug: string; startsAt: Date; endsAt: Date | null }, action: Stop) {
  if ((gathering.endsAt ?? gathering.startsAt).getTime() < Date.now()) return;
  try {
    const guests = await prisma.gatheringRsvp.findMany({ where: { gatheringId: gathering.id, status: { in: ['GOING', 'MAYBE', 'REQUESTED', 'WAITLIST'] } }, select: { userId: true } });
    const told = TOLD[action];
    await notifyMany(guests.map((r) => r.userId), { type: 'EVENT_CHANGE', title: `${gathering.title} ${told.title}`, body: told.body, link: action === 'restore' ? `/experiences/nightlife/${gathering.slug}` : '/account' });
  } catch (error) {
    console.error(`[moderation] guests of ${gathering.id} not told: ${error instanceof Error ? error.name : 'error'}`);
  }
}
