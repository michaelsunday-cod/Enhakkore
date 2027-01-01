import { RECENT_KEY } from './exploreFilters';

/** The listing being written at /host, kept on this device until it is published. */
export const LISTING_KEY = 'enh.host.local.v1';
/** Tells an open page to drop what it still shows from the list below. */
export const LEFT_BEHIND_CLEARED = 'enh:left-behind-cleared';

/**
 * What a member was writing and searching for stays on the device for them only. When their sign-in ends (they
 * sign out, the server ends it, or a browser that does not keep them signed in is opened again), or another
 * member signs in, it goes, so the next person never sees it. The server keeps its own copy of an unfinished listing.
 */
export function clearLeftBehind(): void {
  if (typeof window === 'undefined') return;
  for (const key of [LISTING_KEY, RECENT_KEY]) {
    try { window.localStorage.removeItem(key); } catch { /* private window */ }
  }
  window.dispatchEvent(new Event(LEFT_BEHIND_CLEARED));
}
