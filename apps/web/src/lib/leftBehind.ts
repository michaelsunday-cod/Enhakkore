import { RECENT_KEY } from './exploreFilters';

/** The listing being written at /host, kept on this device until it is published. */
export const LISTING_KEY = 'enh.host.local.v1';
/** The last few meeting places a host used, offered again when they pick a location. */
export const PLACES_KEY = 'enh.host.places';
/** Changes each time a sign-in ends, so an address searched from before then is told apart (lib/pastSearch.ts). */
export const SIGN_IN_ROUND_KEY = 'enh.sign-in-round';
/** Messages waiting to be sent from a chat, kept for the member who wrote them (lib/useOutbox.ts). */
export const outboxKey = (memberId: string, conversation: string) => `enh.outbox.${memberId}.${conversation}`;
/** Tells an open page to drop what it still shows from the list below. */
export const LEFT_BEHIND_CLEARED = 'enh:left-behind-cleared';

/** Messages not sent yet, and saved copies of the admin pages, of a member's drafts list, and of any page they searched (the words are in the name). */
const LEFT_COPIES = /^(enh\.outbox\.|enh:c:(adm:|host-drafts:|(xp-explore|xp-places|voting):(.*&)?q=))/;

/**
 * What a member was writing and searching for stays on the device for them only. When their sign-in ends (they
 * sign out, the server ends it, or a browser that does not keep them signed in is opened again), or another
 * member signs in, it goes, so the next person never sees it. The server keeps its own copy of an unfinished listing.
 */
export function clearLeftBehind(): void {
  if (typeof window === 'undefined') return;
  for (const key of [LISTING_KEY, PLACES_KEY, RECENT_KEY]) {
    try { window.localStorage.removeItem(key); } catch { /* private window */ }
  }
  try {
    Object.keys(window.localStorage).filter((k) => LEFT_COPIES.test(k)).forEach((k) => window.localStorage.removeItem(k));
  } catch { /* private window */ }
  try { window.localStorage.setItem(SIGN_IN_ROUND_KEY, String(Date.now())); } catch { /* private window */ }
  window.dispatchEvent(new Event(LEFT_BEHIND_CLEARED));
}
