/** Two letters for a picture-less person or group. */
export function initialsOf(name: string): string {
  const parts = name.replace(/^@/, '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : (parts[0]?.[1] ?? ''))).toUpperCase() || '?';
}

/** "14:05" today, "Mon" this week, "3 Dec" before that (East Africa Time, as the website). */
export function inboxTime(iso: string | null, locale = 'en-GB', now = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const tz = 'Africa/Dar_es_Salaam';
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: tz });
  try {
    if (day(date) === day(now)) return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: tz });
    if (now.getTime() - date.getTime() < 6 * 86_400_000) return date.toLocaleDateString(locale, { weekday: 'short', timeZone: tz });
    return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: tz });
  } catch {
    return date.toLocaleDateString();
  }
}

/** Time under a bubble. */
export function bubbleTime(iso: string, locale = 'en-GB'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });
  } catch {
    return '';
  }
}

/** The calendar day in East Africa (UTC+3 all year), as "2026-12-31". */
export function dayKey(iso: string | number): string {
  const ms = typeof iso === 'number' ? iso : Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** The words between two days of a chat: Today, Yesterday, or the date. */
export function dayLabel(iso: string, locale: string, words: { today: string; yesterday: string }, now = Date.now()): string {
  const key = dayKey(iso);
  if (!key) return '';
  if (key === dayKey(now)) return words.today;
  if (key === dayKey(now - 86_400_000)) return words.yesterday;
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  try {
    return new Date(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Africa/Dar_es_Salaam' });
  } catch {
    return key;
  }
}

/** When an activity or event starts: "Sat, 20 Dec, 10:00". */
export function startLabel(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });
  } catch {
    return '';
  }
}

type Placed = { createdAt: string; authorId: string; mine: boolean };

/**
 * Where a message stands among its neighbours: the first of a day gets the date above it, and the
 * first of a run by one person gets their name and picture. Authors the server does not name
 * (age safety) may be different people, so they never form a run.
 */
export function placeOf(m: Placed, older: Placed | undefined): { day: boolean; first: boolean } {
  const day = !older || dayKey(older.createdAt) !== dayKey(m.createdAt);
  return { day, first: day || older!.mine !== m.mine || older!.authorId !== m.authorId || (!m.mine && !m.authorId) };
}
