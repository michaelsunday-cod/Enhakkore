import { getStore } from '@/core/storage/store';

/* ----------------------------- recent searches ----------------------------- */

const RECENT_KEY = 'enh.search.recent';
/** How many recent searches the search screen offers (Miller: a short list). */
export const RECENT_MAX = 6;

/** This phone's recent Explore searches, newest first. Kept only on this device. */
export function recentSearches(): string[] {
  try {
    const raw = getStore().getString(RECENT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Puts a search at the top of the list (once, ignoring case). Returns the new list. */
export function rememberSearch(q: string): string[] {
  const text = q.trim().slice(0, 80);
  if (!text) return recentSearches();
  const next = [text, ...recentSearches().filter((x) => x.toLowerCase() !== text.toLowerCase())].slice(0, RECENT_MAX);
  try {
    getStore().set(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Not kept this time; the search still runs.
  }
  return next;
}

export function clearRecentSearches() {
  try {
    getStore().remove(RECENT_KEY);
  } catch {
    // Nothing to clear.
  }
}
