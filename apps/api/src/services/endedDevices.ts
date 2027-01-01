import { prisma } from '../lib/prisma';

type DeviceKind = 'BROWSER' | 'ANDROID' | 'IOS' | 'UNKNOWN';

/** What kind of device a session belongs to, from the user agent kept when it signed in. */
export function deviceKind(userAgent: string | null): DeviceKind {
  const ua = userAgent ?? '';
  if (/^Mozilla\//i.test(ua)) return 'BROWSER';
  if (/okhttp|android/i.test(ua)) return 'ANDROID';
  if (/CFNetwork|Darwin|iPhone|iPad/i.test(ua)) return 'IOS';
  return 'UNKNOWN';
}

/**
 * Stops notifications to devices whose session has just been ended from somewhere else: signed out
 * from another device, a new password, two-step sign-in turned on, or the account suspended.
 *
 * A notification record does not say which session it came from, so every record of the same kind of
 * device goes. The devices that are still signed in register again the next time they are opened; an
 * ended one cannot, because registering needs a session. So a lost phone goes quiet at once, and the
 * most another phone of the same kind misses is the alerts sent before its next opening.
 *
 * Call it after the sessions are revoked, with the time taken just before.
 */
export async function silenceEndedDevices(userId: string, since: Date): Promise<void> {
  const ended = await prisma.session.findMany({ where: { userId, revokedAt: { gte: since } }, select: { userAgent: true } });
  const kinds = new Set(ended.map((s) => deviceKind(s.userAgent)));
  if (kinds.size === 0) return;
  const unknown = kinds.has('UNKNOWN');
  const platforms = (['ANDROID', 'IOS'] as const).filter((p) => unknown || kinds.has(p));
  if (platforms.length > 0) await prisma.deviceToken.deleteMany({ where: { userId, platform: { in: platforms } } });
  if (unknown || kinds.has('BROWSER')) await prisma.pushSubscription.deleteMany({ where: { userId } });
}
