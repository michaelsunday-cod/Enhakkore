import { inviteFrom, invitePath, type InviteTarget } from '@enhakkore/shared';
import { getStore } from '@/core/storage/store';

/** The invitation somebody chose to join before they had an account, kept until they are in. */
const KEY = 'enhakkore.pending-invite';
/** Long enough to create an account and confirm an email, not so long that it surprises them another day. */
const KEEP_MS = 24 * 60 * 60 * 1000;

export function keepInvite(target: InviteTarget, now = Date.now()) {
  getStore().set(KEY, JSON.stringify({ path: invitePath(target), at: now }));
}

export function dropInvite() {
  getStore().remove(KEY);
}

/** The kept invitation's address, once: reading it takes it out. */
export function takeInvite(now = Date.now()): string | null {
  const raw = getStore().getString(KEY);
  if (!raw) return null;
  dropInvite();
  try {
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    const target = typeof path === 'string' ? inviteFrom(path) : null;
    return target && typeof at === 'number' && now - at < KEEP_MS ? invitePath(target) : null;
  } catch {
    return null;
  }
}
