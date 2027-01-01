import { prisma } from '../lib/prisma';
import { notify } from './notifications';

/**
 * Until 1 January 2027 the team could close a space to one age group. Spaces are open to every age now, so that
 * tool is gone, but a member who lost their place then is still owed the notice if it could not be sent: they
 * can no longer take part because the space's access arrangements changed. The
 * notice never mentions an age, another member or the review. The ids of the people removed are kept with the
 * closure (internal only, never returned by any address) so a notice that could not be written can be sent
 * again; a per-person key means a retry never sends a second notice to someone already told.
 */
const CLOSED_PREFIX = 'ageReview.closedSpace:';
interface ClosedRecord { name: string; kind: string; closedAt: string; ids: string[] }

export const closureNoticeKey = (communityId: string) => `age-space-closed:${communityId}`;

async function readClosure(communityId: string): Promise<ClosedRecord | null> {
  const raw = (await prisma.platformSetting.findUnique({ where: { key: CLOSED_PREFIX + communityId } }))?.value;
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as ClosedRecord;
    return Array.isArray(value.ids) ? value : null;
  } catch {
    return null;
  }
}

async function noticesSent(communityId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await prisma.notification.findMany({ where: { userId: { in: ids }, dedupeKey: closureNoticeKey(communityId) }, select: { userId: true } });
  return new Set(rows.map((row) => row.userId));
}

/**
 * Sends the notice to each removed member who does not have it yet. The outcome is counted from the notices
 * actually stored afterwards, not from what was attempted, so a failure is reported as not sent.
 */
export async function sendClosureNotices(communityId: string): Promise<{ recipients: number; notified: number; notSent: number } | null> {
  const record = await readClosure(communityId);
  if (!record) return null;
  const already = await noticesSent(communityId, record.ids);
  for (const userId of record.ids) {
    if (already.has(userId)) continue;
    try {
      await notify({
        userId,
        type: 'SYSTEM_ALERT',
        title: `Access to “${record.name}” has changed`,
        body: `You can no longer take part in the ${record.kind} “${record.name}” because its access arrangements have changed.`,
        dedupeKey: closureNoticeKey(communityId),
      });
    } catch {
      // Counted below as not sent; the team can send it again from the review list.
    }
  }
  const sent = await noticesSent(communityId, record.ids);
  return { recipients: record.ids.length, notified: sent.size, notSent: record.ids.length - sent.size };
}

/** Closures with notices still not sent, for the review list (space name and a count only). */
export async function unsentClosureNotices() {
  const rows = await prisma.platformSetting.findMany({ where: { key: { startsWith: CLOSED_PREFIX } }, select: { key: true, value: true }, take: 1000 });
  const out: { id: string; kind: string; name: string; closedAt: string; notSent: number }[] = [];
  for (const row of rows) {
    const id = row.key.slice(CLOSED_PREFIX.length);
    let record: ClosedRecord;
    try { record = JSON.parse(row.value) as ClosedRecord; } catch { continue; }
    if (!Array.isArray(record.ids) || !record.ids.length) continue;
    const notSent = record.ids.length - (await noticesSent(id, record.ids)).size;
    if (notSent > 0) out.push({ id, kind: record.kind, name: record.name, closedAt: record.closedAt, notSent });
  }
  return out;
}
