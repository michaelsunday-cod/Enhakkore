/**
 * Explore's filter rules, shared by the page and its tests. Discover / Upcoming / Recaps
 * (Activities) and All events / Voting (Events) live in the filter panel as "Show".
 * Only filters the API supports: show, city, from date, include past events.
 */
export type ExploreTab = 'activities' | 'communities' | 'events';
export interface ExploreFilters { show: string; city: string; from: string; past: boolean }
export const NO_FILTERS: ExploreFilters = { show: '', city: '', from: '', past: false };

export function showOptions(tab: ExploreTab, searching = false): { key: string; label: string }[] {
  if (tab === 'activities') return [{ key: '', label: 'Discover' }, { key: 'upcoming', label: 'Upcoming' }, ...(searching ? [] : [{ key: 'recaps', label: 'Recaps' }])];
  if (tab === 'events') return [{ key: '', label: 'All events' }, { key: 'voting', label: 'Voting' }];
  return [];
}

/** Drop what does not apply to this tab (communities have no dates; recaps have no city or date). */
export function filtersFor(tab: ExploreTab, v: ExploreFilters): ExploreFilters {
  const show = showOptions(tab).some((o) => o.key === v.show) ? v.show : '';
  const recaps = tab === 'activities' && show === 'recaps';
  return {
    show,
    city: recaps ? '' : v.city,
    from: tab === 'communities' || recaps ? '' : v.from,
    past: tab === 'events' && show !== 'voting' ? v.past : false,
  };
}

/** The chips under the search bar, each removable on its own. */
export function activeChips(tab: ExploreTab, v: ExploreFilters): { key: keyof ExploreFilters; label: string }[] {
  const out: { key: keyof ExploreFilters; label: string }[] = [];
  const show = showOptions(tab).find((o) => o.key === v.show && o.key);
  if (show) out.push({ key: 'show', label: show.label });
  if (v.city) out.push({ key: 'city', label: v.city });
  if (v.from) out.push({ key: 'from', label: `From ${new Date(`${v.from}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` });
  if (v.past) out.push({ key: 'past', label: 'Past events too' });
  return out;
}

/* Recent searches on this device. */
export const RECENT_KEY = 'enh.search.recent';
export const RECENT_MAX = 6;
export function addRecent(list: string[], q: string): string[] {
  const t = q.trim().slice(0, 80);
  if (t.length < 2) return list;
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, RECENT_MAX);
}
