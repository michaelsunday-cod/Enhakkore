'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { readCache, writeCache } from '@/lib/cache';
import { api, getToken } from '@/lib/api';
import { LEFT_BEHIND_CLEARED } from '@/lib/leftBehind';
import { useSearchWords } from '@/lib/pastSearch';
import { useSession } from '@/lib/session';
import { Select } from '@/components/ui/Select';
import { RecapFeed } from '@/components/recaps/Recaps';
import { VotingDiscovery } from '@/components/voting/VotingDiscovery';
import { HeroTop, pagePhoto } from '@/components/layout/HeroTop';
import { activeChips, addRecent, filtersFor, RECENT_KEY, showOptions, type ExploreFilters } from '@/lib/exploreFilters';

/**
 * Explore: the first screen. Three tabs (Activities, Communities, Events),
 * small category chips, a searchable country picker (Tanzania until the
 * member picks another; remembered on this device), city, date and search.
 * Everything is read from /public/xp/explore; counts are real.
 */

type Tab = 'activities' | 'communities' | 'events';
interface Card {
  type: 'ACTIVITY' | 'GATHERING' | 'EVENT' | 'COMMUNITY';
  id: string; slug: string; title: string; href: string; image: string | null; summary: string | null;
  category: string | null; chip: string; city: string | null; country: string | null; where: string | null;
  startsAt: string | null; recurring: boolean; count: number; countLabel: string; capacity: number | null;
  host: string | null; registration: 'OPEN' | 'FULL' | 'CLOSED' | null; official: boolean; global: boolean;
}
interface Result { total: number; all: number; page: number; hasMore: boolean; chips: { key: string; label: string; count: number }[]; cities: { name: string; count: number }[]; items: Card[] }

const TABS: [Tab, string][] = [['activities', 'Activities'], ['communities', 'Communities'], ['events', 'Events']];
export const COUNTRY_KEY = 'enh.explore.country';
const DEFAULT_COUNTRY = 'TZ';
export const flag = (code: string) => (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌍');
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dar_es_Salaam' });
const SAVE_TYPE: Record<Card['type'], string | null> = { ACTIVITY: 'ACTIVITY', EVENT: 'EVENT', COMMUNITY: 'COMMUNITY', GATHERING: null };

export function readCountry() {
  try { const v = localStorage.getItem(COUNTRY_KEY); if (v === 'ALL') return ''; if (v && /^[A-Z]{2}$/.test(v)) return v; } catch { /* private mode */ }
  return DEFAULT_COUNTRY;
}

export function ExploreApp({ heroImage }: { heroImage?: string | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (['activities', 'communities', 'events'].includes(params.get('tab') ?? '') ? params.get('tab') : 'activities') as Tab;
  const cat = params.get('cat') ?? '';
  const city = params.get('city') ?? '';
  const { q, ready } = useSearchWords();
  const from = params.get('from') ?? '';
  const whenAll = params.get('when') === 'all';
  const view = (['upcoming', 'recaps'].includes(params.get('view') ?? '') ? params.get('view') : 'discover') as 'discover' | 'upcoming' | 'recaps';
  // Events → Voting: campaigns live in their own tab, never mixed into the event list.
  const voting = tab === 'events' && params.get('view') === 'voting';
  // The country: the address wins (shared links), then this device's choice, then Tanzania.
  const [country, setCountryState] = useState<string | null>(params.has('country') ? (params.get('country') ?? '').toUpperCase() : null);
  useEffect(() => { if (country === null) setCountryState(readCountry()); }, [country]);
  const [countries, setCountries] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => {
    const cached = readCache<{ code: string; name: string }[]>('countries');
    if (cached) setCountries(cached);
    void api.get<{ code: string; name: string }[]>('/public/countries').then((r) => { const list = r.map((c) => ({ code: c.code, name: c.name })); setCountries(list); writeCache('countries', list); }).catch(() => undefined);
  }, []);

  const [data, setData] = useState<Result | null>(null);
  const [items, setItems] = useState<Card[]>([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState(false);
  const [search, setSearch] = useState(q);
  useEffect(() => { if (ready) setSearch(q); }, [q, ready]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false });
  };
  const chooseCountry = (code: string) => {
    try { localStorage.setItem(COUNTRY_KEY, code || 'ALL'); } catch { /* private mode */ }
    setCountryState(code);
    set({ country: code || 'ALL', city: null });
  };
  const effectiveCountry = country === 'ALL' ? '' : country;

  const query = useMemo(() => {
    if (effectiveCountry === null || voting || !ready) return null;
    const s = new URLSearchParams({ tab, ...(effectiveCountry ? { country: effectiveCountry } : {}), ...(cat ? { cat } : {}), ...(city ? { city } : {}), ...(q ? { q } : {}), ...(from ? { from } : {}), ...(whenAll ? { when: 'all' } : {}), ...(tab === 'activities' && view === 'upcoming' ? { view } : {}) });
    return s.toString();
  }, [tab, effectiveCountry, cat, city, q, from, whenAll, view, voting, ready]);

  // First page whenever the filters change; later pages append.
  const live = useRef(0);
  useEffect(() => {
    if (!query) return;
    const id = ++live.current;
    // What this device saw last time for these filters shows at once; the live answer replaces it.
    // Signed out while it was loading: a search is not kept for the next person.
    const mine = getToken();
    const seen = readCache<Result>(`xp-explore:${query}`);
    setData(seen); setItems(seen?.items ?? []); setError(null); setPage(1);
    void api.get<Result>(`/public/xp/explore?${query}`).then((r) => { if (getToken() === mine) writeCache(`xp-explore:${query}`, r); if (live.current === id) { setData(r); setItems(r.items); } }).catch(() => { if (live.current === id && !seen) setError('Explore could not load. Check your connection and try again.'); });
  }, [query]);
  const more = async () => {
    if (!query || !data) return;
    const next = page + 1;
    const r = await api.get<Result>(`/public/xp/explore?${query}&page=${next}`).catch(() => null);
    if (r) { setItems((prev) => [...prev, ...r.items]); setData(r); setPage(next); }
  };

  const countryName = effectiveCountry ? countries.find((c) => c.code === effectiveCountry)?.name ?? effectiveCountry : 'All countries';
  const current: ExploreFilters = { show: voting ? 'voting' : tab === 'activities' && view !== 'discover' ? view : '', city, from, past: whenAll };
  const chips = activeChips(tab, current);
  const filterCount = chips.length;
  const applyFilters = (v: ExploreFilters) => { const n = filtersFor(tab, v); set({ view: n.show || null, city: n.city || null, from: n.from || null, when: n.past ? 'all' : null, ...(n.show === 'voting' ? { cat: null } : {}) }); };
  const removeChip = (key: keyof ExploreFilters) => applyFilters({ ...current, [key]: key === 'past' ? false : '' });
  const [recent, setRecent] = useState<string[]>([]);
  const [searchFocus, setSearchFocus] = useState(false);
  useEffect(() => { try { setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')); } catch { /* private mode */ } }, []);
  useEffect(() => {
    const drop = () => setRecent([]);
    window.addEventListener(LEFT_BEHIND_CLEARED, drop);
    return () => window.removeEventListener(LEFT_BEHIND_CLEARED, drop);
  }, []);
  const remember = (text: string) => setRecent((cur) => { const next = addRecent(cur, text); try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ } return next; });
  const clearRecent = () => { setRecent([]); try { localStorage.removeItem(RECENT_KEY); } catch { /* private mode */ } };
  const runSearch = (text: string) => { const t = text.trim(); setSearch(t); if (t) remember(t); set({ q: t || null }); setSearchFocus(false); };
  const noun = voting ? 'campaigns or candidates' : tab === 'activities' ? 'activities' : tab === 'communities' ? 'communities' : 'events';

  return (
    <div className="pb-10" data-testid="explore">
      <HeroTop brand title="Explore" slides={[pagePhoto('explore', heroImage)]} lead={`Discover ${tab === 'activities' ? 'Activities' : tab === 'communities' ? 'Communities' : 'Events'}`} place={effectiveCountry ? countryName : 'every country'} tagline="Join · Meet · Play · Explore" testId="explore-hero">
        <div className="inline-block">
          <Select aria-label="Country" value={effectiveCountry ?? ''} onChange={(e) => chooseCountry(e.target.value)} searchAt={1} data-testid="explore-country" className="h-9 max-w-[12rem] rounded-full border border-white/45 bg-white/15 pl-3 pr-8 text-[0.8rem] font-semibold text-white backdrop-blur">
            <option value="">🌍 All countries</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </Select>
        </div>
      </HeroTop>
      <div className="relative z-10 mx-auto -mt-7 max-w-5xl px-4">
      <form className="relative flex items-center gap-2" role="search" onSubmit={(e) => { e.preventDefault(); runSearch(search); }}>
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search {noun}</span>
          <svg className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-[#232838]" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} onFocus={() => setSearchFocus(true)} onBlur={() => window.setTimeout(() => setSearchFocus(false), 150)} enterKeyHint="search" placeholder={`Search ${noun}...`} data-testid="explore-search" className="h-14 w-full rounded-full border border-[#f7f4ee] bg-white pl-14 pr-5 text-[0.95rem] text-[#111521] outline-none placeholder:text-[#5d6474] focus:border-[#d4b07a]" />
        </label>
        {<button type="button" onClick={() => setFilters((v) => !v)} aria-expanded={filters} aria-label={`Filter${filterCount ? `, ${filterCount} on` : ''}`} data-testid="explore-filters" className={`relative inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full border ${filters || filterCount ? 'border-[#d4b07a] bg-[#d4b07a] text-[#0b0d14]' : 'border-[#f7f4ee] bg-white text-[#111521]'}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 6h16M7 12h10M10 18h4" /></svg>
          {filterCount ? <span className="absolute -right-0.5 -top-0.5 grid h-5 w-5 place-items-center rounded-full bg-[#111521] text-[0.65rem] font-bold text-white">{filterCount}</span> : null}
        </button>}
        {searchFocus && !search.trim() && recent.length > 0 && (
          <div className="absolute inset-x-0 top-[3.75rem] z-20 rounded-2xl border border-[#e9e4da] bg-white p-2 shadow-[0_18px_40px_-20px_rgba(7,9,15,0.45)]" data-testid="explore-recent">
            <div className="flex items-center justify-between px-2 py-1"><p className="text-[0.72rem] font-semibold text-[#5d6474]">Recent searches</p><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={clearRecent} className="text-[0.75rem] font-semibold text-[#232838] underline" data-testid="explore-recent-clear">Clear</button></div>
            <ul>{recent.map((r) => <li key={r}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => runSearch(r)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-[0.9rem] text-[#111521] hover:bg-[#f7f4ee]"><span aria-hidden className="text-[#5d6474]">↺</span>{r}</button></li>)}</ul>
          </div>
        )}
      </form>
      </div>
      <div className="mx-auto max-w-5xl px-4">

      <Link href="/host" data-testid="explore-host-banner" className="group mt-3 flex items-center gap-3 rounded-2xl bg-[#111521] px-3.5 py-2.5 text-white transition active:scale-[0.99]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e3c891] to-[#b38a52] text-[#111521]" aria-hidden>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.88rem] font-bold leading-tight">Create &amp; host</span>
          <span className="block truncate text-[0.72rem] text-white/65">Activities, events and trips — live in minutes</span>
        </span>
        <svg className="shrink-0 text-[#8a6630] transition group-hover:translate-x-0.5" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </Link>

      {filters && (
        <div className="mt-2 grid gap-4 rounded-2xl border border-[#e9e4da] bg-white p-4" data-testid="explore-filter-panel">
          {showOptions(tab, !!q).length > 0 && (
            <fieldset data-testid="explore-filter-show">
              <legend className="mb-1.5 text-[0.72rem] font-semibold text-[#5d6474]">Show</legend>
              <div className="flex flex-wrap gap-1.5">{showOptions(tab, !!q).map((o) => <Chip key={o.key || 'all'} on={current.show === o.key} onClick={() => applyFilters({ ...current, show: o.key })} label={o.label} testId={`explore-show-${o.key || 'default'}`} />)}</div>
            </fieldset>
          )}
          {!voting && current.show !== 'recaps' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-[0.72rem] font-semibold text-[#5d6474]">City
                <Select value={city} onChange={(e) => applyFilters({ ...current, city: e.target.value })} disabled={!effectiveCountry} className="mt-0.5 h-10 w-full rounded-xl border border-[#e9e4da] px-3 text-sm text-[#111521]">
                  <option value="">{effectiveCountry ? `All of ${countryName}` : 'Pick a country first'}</option>
                  {(data?.cities ?? []).map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
                </Select>
              </label>
              {tab !== 'communities' && (
                <label className="text-[0.72rem] font-semibold text-[#5d6474]">From date
                  <input type="date" value={from} onChange={(e) => applyFilters({ ...current, from: e.target.value })} className="mt-0.5 h-10 w-full rounded-xl border border-[#e9e4da] px-3 text-sm text-[#111521]" />
                </label>
              )}
              {tab === 'events' && (
                <label className="flex min-h-11 items-center gap-2 text-[0.85rem] font-semibold text-[#111521]">
                  <input type="checkbox" checked={whenAll} onChange={(e) => applyFilters({ ...current, past: e.target.checked })} className="h-5 w-5" /> Include past events
                </label>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-[#f4efe6] pt-3">
            <button type="button" onClick={() => applyFilters({ show: '', city: '', from: '', past: false })} disabled={!filterCount} className="h-11 px-2 text-[0.85rem] font-semibold text-[#232838] underline disabled:opacity-40" data-testid="explore-filters-clear">Clear filters</button>
            <button type="button" onClick={() => setFilters(false)} className="h-11 rounded-full bg-[#111521] px-5 text-[0.88rem] font-semibold text-white" data-testid="explore-filters-done">Show results</button>
          </div>
        </div>
      )}

      <div className="mt-5 grid grid-cols-3 rounded-full bg-[#f4efe6] p-1" role="tablist" aria-label="Explore">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-testid={`explore-tab-${k}`} onClick={() => set({ tab: k === 'activities' ? null : k, cat: null, from: k === 'communities' ? null : from || null, when: null, view: null })} className={`h-9 rounded-full text-[0.84rem] font-bold transition ${tab === k ? 'bg-gradient-to-r from-[#e3c891] to-[#b38a52] text-white' : 'text-[#232838]'}`}>{label}</button>
        ))}
      </div>

      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="explore-active-filters" aria-label="Filters on">
          {chips.map((c) => <button key={c.key} type="button" onClick={() => removeChip(c.key)} aria-label={`Remove ${c.label}`} data-testid={`explore-active-${c.key}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111521] pl-3 pr-2 text-[0.78rem] font-semibold text-white">{c.label}<span aria-hidden className="text-[0.9rem] leading-none">×</span></button>)}
          {chips.length > 1 && <button type="button" onClick={() => applyFilters({ show: '', city: '', from: '', past: false })} className="h-8 px-2 text-[0.78rem] font-semibold text-[#232838] underline" data-testid="explore-clear-filters">Clear all</button>}
        </div>
      )}

      {voting ? ready && <VotingDiscovery q={q} country={effectiveCountry ?? ''} /> : tab === 'activities' && view === 'recaps' ? (
        <div className="mt-3"><RecapFeed empty={<div className="rounded-2xl border border-dashed border-[#e9e4da] bg-white p-6 text-center" data-testid="recaps-empty"><p className="font-bold text-[#111521]">No recaps yet.</p><p className="mt-1 text-[0.85rem] text-[#5d6474]">After an activity, people who took part can share photos and short videos from its page.</p></div>} /></div>
      ) : (<>
      <div className="no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Category">
        <Chip on={!cat} onClick={() => set({ cat: null })} label="All" count={data?.all} testId="explore-chip-all" />
        {(data?.chips ?? []).filter((c) => c.count > 0 || c.key === cat || tab !== 'events').map((c) => <Chip key={c.key} on={cat === c.key} onClick={() => set({ cat: c.key })} label={c.label} count={c.count} testId={`explore-chip-${c.key}`} />)}
      </div>

      {(city || q) && (
        <p className="mt-2 text-[0.78rem] text-[#5d6474]">
          {q && <>Results for “<strong className="text-[#111521]">{q}</strong>” <button type="button" className="font-bold text-[#a87d45] underline" onClick={() => set({ q: null })}>clear</button></>}
          {q && city && ' · '}
          {city && <>In <strong className="text-[#111521]">{city}</strong></>}
        </p>
      )}

      <div className="mt-3" aria-live="polite">
        {error ? <p className="rounded-2xl bg-white p-5 text-center text-sm text-[#b42318]">{error}</p>
          : !data ? <Skeleton />
          : items.length ? (
            <>
              <p className="mb-2 text-[0.74rem] font-semibold text-[#5d6474]" data-testid="explore-count">{data.total} {data.total === 1 ? noun.replace(/ies$/, 'y').replace(/s$/, '') : noun} · {countryName}</p>
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" data-testid="explore-list">{items.map((c) => <li key={`${c.type}-${c.id}`}><ExploreCard c={c} /></li>)}</ul>
              {data.hasMore && <button type="button" onClick={() => void more()} className="mx-auto mt-4 block h-11 rounded-full border border-[#111521] px-6 text-sm font-bold text-[#111521]" data-testid="explore-more">Show more</button>}
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#e9e4da] bg-white p-6 text-center" data-testid="explore-empty">
              <p className="font-bold text-[#111521]">No {noun} {cat ? 'in this category ' : ''}{effectiveCountry ? `in ${city || countryName} ` : ''}yet.</p>
              <p className="mt-1 text-[0.85rem] text-[#5d6474]">{effectiveCountry ? 'Explore another country or check back later.' : 'Check back later.'}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {effectiveCountry && <button type="button" onClick={() => chooseCountry('')} className="h-10 rounded-full bg-[#111521] px-4 text-sm font-bold text-white">See all countries</button>}
                {tab === 'activities' && <Link href="/experiences/create" className="inline-flex h-10 items-center rounded-full border border-[#111521] px-4 text-sm font-bold text-[#111521]">Host an activity</Link>}
                {tab === 'communities' && <Link href="/experiences/suggest" className="inline-flex h-10 items-center rounded-full border border-[#111521] px-4 text-sm font-bold text-[#111521]">Request a community</Link>}
              </div>
            </div>
          )}
      </div>
      </>)}
      <SaveSync />
      </div>
    </div>
  );
}

function Chip({ on, onClick, label, count, testId }: { on: boolean; onClick: () => void; label: string; count?: number; testId: string }) {
  return (
    <button type="button" role="tab" aria-selected={on} onClick={onClick} data-testid={testId} className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[0.78rem] font-semibold transition ${on ? 'bg-[#a87d45] text-white' : 'border border-[#e9e4da] bg-white text-[#232838]'}`}>
      {label}{count != null && <span className={`text-[0.68rem] ${on ? 'text-white' : 'text-[#8d93a1]'}`}>{count}</span>}
    </button>
  );
}

function Skeleton() {
  return <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading">{Array.from({ length: 6 }, (_, i) => <li key={i} className="flex h-[5.75rem] animate-pulse gap-3 rounded-2xl bg-white p-2"><span className="h-full w-[5.25rem] rounded-xl bg-[#f7f4ee]" /><span className="flex-1 space-y-2 py-1"><span className="block h-3 w-3/4 rounded bg-[#f7f4ee]" /><span className="block h-3 w-1/2 rounded bg-[#f7f4ee]" /></span></li>)}</ul>;
}

/* ---------------------- saved hearts (one request) ---------------------- */

const savedState = { ids: new Set<string>(), loaded: false, listeners: new Set<() => void>() };
function SaveSync() {
  const { status } = useSession();
  useEffect(() => {
    if (status !== 'authenticated' || savedState.loaded) return;
    savedState.loaded = true;
    void api.get<string[]>('/community/saved/ids').then((ids) => { savedState.ids = new Set(ids); savedState.listeners.forEach((f) => f()); }).catch(() => { savedState.loaded = false; });
  }, [status]);
  return null;
}
function SaveHeart({ type, id, title }: { type: string; id: string; title: string }) {
  const { status } = useSession();
  const key = `${type}:${id}`;
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const f = () => tick((n) => n + 1); savedState.listeners.add(f); return () => { savedState.listeners.delete(f); }; }, []);
  const on = savedState.ids.has(key);
  const icon = <svg width="18" height="18" viewBox="0 0 32 32" aria-hidden><path d="M16 28c7-4.733 14-10 14-17a6.98 6.98 0 0 0-7-7c-1.8 0-3.58.68-4.95 2.05L16 8.1l-2.05-2.05a6.98 6.98 0 0 0-9.9 0A6.98 6.98 0 0 0 2 11c0 7 7 12.267 14 17z" fill={on ? 'var(--like-on-image)' : 'rgba(0,0,0,0.25)'} stroke="#fff" strokeWidth="2.5" /></svg>;
  const cls = 'absolute right-1 top-1 inline-flex h-9 w-9 items-center justify-center';
  if (status !== 'authenticated') return <Link href="/signin" aria-label={`Sign in to save ${title}`} className={cls}>{icon}</Link>;
  return (
    <button type="button" disabled={busy} aria-pressed={on} aria-label={on ? `Remove ${title} from saved` : `Save ${title}`} data-testid="explore-save" className={cls}
      onClick={async (e) => {
        e.preventDefault(); e.stopPropagation();
        setBusy(true);
        try {
          const r = await api.post<{ saved: boolean }>('/community/saved', { itemType: type, itemId: id });
          if (r.saved) savedState.ids.add(key); else savedState.ids.delete(key);
          savedState.listeners.forEach((f) => f());
        } catch { /* left as it was */ } finally { setBusy(false); }
      }}>{icon}</button>
  );
}

/* -------------------------------- cards -------------------------------- */

function ExploreCard({ c }: { c: Card }) {
  const save = SAVE_TYPE[c.type];
  const reg = c.registration === 'FULL' ? { t: 'Full', cls: 'bg-[#fdf0ee] text-[#b42318]' } : c.registration === 'CLOSED' ? { t: c.type === 'EVENT' ? 'Ended' : 'Closed', cls: 'bg-[#f7f4ee] text-[#5d6474]' } : c.registration === 'OPEN' ? { t: 'Open', cls: 'bg-[#f7f4ee] text-[#1a6340]' } : null;
  const count = c.count > 0 ? `${c.count.toLocaleString()} ${c.countLabel}${c.capacity ? ` of ${c.capacity}` : ''}` : c.type === 'COMMUNITY' ? 'Be one of the first to join' : c.capacity ? `${c.capacity} places` : null;
  return (
    <div className="relative">
      <Link href={c.href} prefetch={false} className="flex gap-3 rounded-2xl border border-[#e9e4da] bg-white p-2 transition hover:border-[#a87d45]/60 active:scale-[0.99]" data-testid="explore-card">
        <span className="relative h-[5.75rem] w-[5.25rem] shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#111521] to-[#6b4f24]">
          {c.image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={c.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            : <span className="flex h-full w-full items-center justify-center px-1 text-center text-[0.62rem] font-bold uppercase tracking-wide text-[#e3c891]">{c.category ?? c.type.toLowerCase()}</span>}
        </span>
        <span className="min-w-0 flex-1 py-0.5 pr-8">
          <span className="flex items-center gap-1.5 text-[0.64rem] font-bold uppercase tracking-wide text-[#a87d45]">
            <span className="truncate">{c.category ?? (c.type === 'GATHERING' ? 'Social' : c.type.toLowerCase())}</span>
            {c.official && c.type === 'COMMUNITY' && <span className="shrink-0 rounded-full bg-[#111521] px-1.5 py-px text-[0.56rem] text-white">Official</span>}
          </span>
          <span className="line-clamp-2 text-[0.9rem] font-extrabold leading-snug text-[#111521]">{c.title}</span>
          {c.type === 'COMMUNITY'
            ? <span className="line-clamp-1 text-[0.74rem] text-[#5d6474]">{c.summary ?? c.where ?? ''}</span>
            : <span className="block truncate text-[0.74rem] text-[#5d6474]">{c.startsAt ? when(c.startsAt) : c.recurring ? 'Repeats — see the dates' : 'Date to be announced'}</span>}
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[0.7rem] text-[#5d6474]">
            <span className="truncate">{c.global ? '🌍 Worldwide' : c.where ?? [c.city, c.country].filter(Boolean).join(', ')}</span>
          </span>
          <span className="mt-1 flex items-center gap-1.5 text-[0.68rem]">
            {reg && <span className={`rounded-full px-1.5 py-px font-bold ${reg.cls}`}>{reg.t}</span>}
            {count && <span className="truncate font-semibold text-[#232838]">{count}</span>}
            {c.host && c.type !== 'COMMUNITY' && <span className="truncate text-[#8d93a1]">· {c.host}</span>}
          </span>
        </span>
      </Link>
      {save && <SaveHeart type={save} id={c.id} title={c.title} />}
    </div>
  );
}
