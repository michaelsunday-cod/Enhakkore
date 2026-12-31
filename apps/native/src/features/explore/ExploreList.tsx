import type { ExploreCard, ExploreTab } from '@enhakkore/api-client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, FlatList, Pressable, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openAppPath } from './appPath';
import { useSession } from '@/core/session/SessionProvider';
import { Button, Card, Icon, IconButton, OfflineBanner, SearchField, Text, useTheme } from '@/ui';
import { useDockSpace } from '@/ui/dock';
import { CategoryTiles, UnderlineTabs } from './Chips';
import { EventPoster } from './EventPoster';
import { ExploreCardView } from './ExploreCardView';
import { FiltersSheet, NO_FILTERS, dayLabel, filtersFor, showOptions, type FilterValues } from './Sheets';
import { SAVE_TYPE, clearRecentSearches, recentSearches, rememberSearch, useCountries, useExplore, useSavedIds, useToggleSaved, type ExploreFilters } from './data';
import { useRailItem } from './RailCard';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { VotingList } from '../voting/VotingList';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** Typing pauses this long before results update (fast enough to feel live, slow enough not to flood the server). */
export const SEARCH_DEBOUNCE_MS = 350;

/** What the whole list opens on: a search, or everything behind one row's "View all". */
export interface ListStart {
  tab: ExploreTab;
  searching?: boolean;
  /** Opens with the filters already up (the search bar's own filter button). */
  filtering?: boolean;
  /** The row it came from, as its heading. */
  title?: string;
  show?: string;
  city?: string;
  /** The communities the member is in, not everything there is. */
  mine?: boolean;
  /** Only for this list; it is not kept as the member's country. */
  country?: string;
}

/**
 * Everything in one tab of Explore, card by card, with its categories, search and
 * filters (what to show, country, city, date). It opens over the rows, and Back returns to them.
 */
export function ExploreList({ start, country: chosen, onCountry, onClose }: { start: ListStart; country: string; onCountry: (code: string) => void; onClose: () => void }) {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const { status } = useSession();
  const [tab, setTab] = useState<ExploreTab>(start.tab);
  const [country, setCountry] = useState(start.country ?? chosen);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<FilterValues>({ ...NO_FILTERS, city: start.city ?? '', show: start.show ?? '' });
  const [sheet, setSheet] = useState(!!start.filtering);
  const [searchOpen, setSearchOpen] = useState(!!start.searching);
  const [recent, setRecent] = useState<string[]>(recentSearches);
  /** A country chosen here is something to look for, like any other filter. */
  const [countryPicked, setCountryPicked] = useState(false);

  // Results follow the typing after a short pause; the keyboard's search key runs it at once.
  useEffect(() => {
    if (!searchOpen) return;
    const text = search.trim();
    if (text === q) return;
    if (text.length > 0 && text.length < 2) return;
    const id = setTimeout(() => setQ(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [search, searchOpen, q]);

  const query: ExploreFilters = useMemo(
    () => ({
      tab,
      ...(country ? { country } : {}),
      ...(filters.cat ? { cat: filters.cat } : {}),
      ...(filters.city ? { city: filters.city } : {}),
      ...(q ? { q } : {}),
      ...(filters.from && tab !== 'communities' ? { from: filters.from } : {}),
      ...(filters.past && tab === 'events' ? { when: 'all' as const } : {}),
      ...(tab === 'activities' && filters.show === 'upcoming' ? { view: 'upcoming' as const } : {}),
    }),
    [tab, country, filters, q],
  );
  const showVoting = tab === 'events' && filters.show === 'voting';
  // In search, nothing is listed until there is something to look for: recent searches and categories come first.
  const suggesting = searchOpen && !q && !countryPicked && !filters.cat && !filters.city && !filters.show && !filters.past && !(filters.from && tab !== 'communities');
  const explore = useExplore(query);
  const pull = usePullRefresh(explore.refetch);
  const countries = useCountries();
  const saved = useSavedIds();
  const toggle = useToggleSaved();

  const first = explore.data?.pages[0];
  const items = useMemo(() => {
    // Pages can overlap if something is published between two loads; show each card once.
    const seen = new Set<string>();
    return (explore.data?.pages ?? []).flatMap((p) => p?.items ?? []).filter((c) => (seen.has(`${c.type}:${c.id}`) ? false : (seen.add(`${c.type}:${c.id}`), true)));
  }, [explore.data]);
  const countryName = country ? countries.data?.find((c) => c.code === country)?.name ?? country : tr('explore.allCountries');
  const noun = tr(`explore.noun.${tab}`, { count: first?.total ?? 0 });

  const catNames = useRef(new Map<string, string>());
  /** The filters in use, each a chip that removes itself. */
  const active = useMemo(() => {
    const list: { key: keyof FilterValues; label: string }[] = [];
    const show = showOptions(tab, tr).find((o) => o.key && o.key === filters.show);
    if (show) list.push({ key: 'show', label: show.label });
    // While a new list is on its way its categories are not known yet, so the last name seen is used.
    // Kept from every answer, so the name is there while the chosen category loads.
    for (const c of first?.chips ?? []) catNames.current.set(c.key, c.label);
    if (filters.cat) list.push({ key: 'cat', label: catNames.current.get(filters.cat) ?? filters.cat });
    if (filters.city) list.push({ key: 'city', label: filters.city });
    if (filters.from && tab !== 'communities') list.push({ key: 'from', label: `${tr('explore.fromDate')}: ${dayLabel(filters.from, tr, i18n.language)}` });
    if (filters.past && tab === 'events') list.push({ key: 'past', label: tr('explore.includePast') });
    return list;
  }, [filters, tab, tr, i18n.language, first]);
  const filterCount = active.length;
  // The row's own name is said only while the list is still what that row opened.
  const asOpened = tab === start.tab && (!start.show || filters.show === start.show) && (!start.city || filters.city === start.city) && (!start.country || country === start.country);
  const listTitle = (asOpened && start.title) || tr(`explore.tabs.${tab}`);
  /** Only categories with something in them, and the chosen one. */
  const categories = (first?.chips ?? []).filter((c) => c.count > 0 || c.key === filters.cat).map((c) => ({ key: c.key, label: c.label }));
  const removeFilter = (key: keyof FilterValues) => setFilters((f) => ({ ...f, [key]: key === 'past' ? false : '' }));

  const chooseTab = (next: ExploreTab) => {
    setTab(next);
    // A filter that does not apply to the new tab (Recaps, Voting, a date for communities) is dropped.
    setFilters((f) => ({ ...filtersFor(next, f), cat: '' }));
  };
  const chooseCountry = (code: string) => {
    onCountry(code);
    setCountry(code);
    setCountryPicked(true);
    setFilters((f) => ({ ...f, city: '' }));
  };
  const openSearch = () => {
    setRecent(recentSearches());
    setSearchOpen(true);
  };
  const closeSearch = () => {
    if (start.searching) return onClose();
    setSearch('');
    setQ('');
    setSearchOpen(false);
  };
  // Android's Back leaves the search, then the list.
  const back = useRef(closeSearch);
  back.current = searchOpen ? closeSearch : onClose;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        back.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  const runSearch = (text: string) => {
    const clean = text.trim();
    setSearch(clean);
    setQ(clean);
    if (clean) setRecent(rememberSearch(clean));
  };
  // Activities, events and communities all have app screens; nothing here opens the website.
  const open = (card: ExploreCard) => {
    if (q) setRecent(rememberSearch(q));
    void openAppPath(card.href, router);
  };
  const heart = (card: ExploreCard) => {
    const type = SAVE_TYPE[card.type];
    if (!type) return undefined;
    if (status !== 'signedIn') return undefined;
    return () => toggle.mutate({ type, id: card.id });
  };

  // Events are posters here too, one to a line.
  const railItem = useRailItem();
  const wide = Math.min(440, useWindowDimensions().width - t.space[4] * 2);
  const poster = (card: ExploreCard) => {
    const toggleIt = heart(card);
    const on = (saved.data ?? []).includes(`${SAVE_TYPE[card.type]}:${card.id}`);
    return <EventPoster item={railItem(card, () => open(card), toggleIt ? { on, toggle: toggleIt } : undefined)} width={wide} height={Math.round(wide * 1.12)} testID="explore-card" />;
  };

  const searchLabel = tr('explore.searchPlaceholder', { what: tr(`explore.noun.${tab}`, { count: 2 }) });
  const filterButton = (
    <IconButton
      icon="sliders-horizontal"
      label={filterCount ? tr('explore.filtersOn', { count: filterCount }) : tr('explore.filters')}
      onPress={() => setSheet(true)}
      variant="filled"
      size="sm"
      badge={filterCount || undefined}
      selected={filterCount > 0}
      testID="explore-filters"
    />
  );
  const topRow = searchOpen ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID="explore-search-bar">
      <IconButton icon="arrow-left" label={tr('common.back')} onPress={closeSearch} testID="explore-search-close" />
      <SearchField
        value={search}
        onChangeText={setSearch}
        onSubmit={runSearch}
        onClear={() => setQ('')}
        placeholder={searchLabel}
        autoFocus
        testID="explore-search"
        trailing={filterButton}
        style={{ flex: 1 }}
      />
    </View>
  ) : (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID="explore-list-bar">
      <IconButton icon="arrow-left" label={tr('common.back')} onPress={onClose} testID="explore-list-close" />
      <Text variant="heading" weight="bold" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{listTitle}</Text>
      <IconButton icon="search" label={searchLabel} onPress={openSearch} testID="explore-list-search" />
      {filterButton}
    </View>
  );

  const header = (
    <View style={{ gap: t.space[3], paddingBottom: t.space[3] }}>
      {topRow}

      {searchOpen ? <UnderlineTabs
        label={tr('tabs.explore')}
        selected={tab}
        onSelect={chooseTab}
        items={[
          ['activities', tr('explore.tabs.activities')],
          ['communities', tr('explore.tabs.communities')],
          ['events', tr('explore.tabs.events')],
        ]}
      /> : null}

      {suggesting ? (
        <View style={{ gap: t.space[4] }} testID="explore-suggestions">
          {recent.length ? (
            <View style={{ gap: t.space[1] }} testID="explore-recent">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text weight="bold" accessibilityRole="header">{tr('explore.recentSearches')}</Text>
                <Button label={tr('common.clear')} variant="ghost" size="sm" full={false} onPress={() => { clearRecentSearches(); setRecent([]); }} testID="explore-recent-clear" />
              </View>
              {recent.map((r) => (
                <Pressable key={r} onPress={() => runSearch(r)} accessibilityRole="button" accessibilityLabel={r} testID="explore-recent-item" style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: pressed ? 0.6 : 1 })}>
                  <Icon name="clock" size={20} color={t.colors.textMuted} />
                  <Text numberOfLines={1} style={{ flex: 1 }}>{r}</Text>
                  <Icon name="chevron-right" size={18} color={t.colors.textFaint} />
                </Pressable>
              ))}
            </View>
          ) : null}
          {showVoting || !categories.length ? null : (
            <View style={{ gap: t.space[2] }}>
              <Text weight="bold" accessibilityRole="header">{tr('explore.category')}</Text>
              <CategoryTiles label={tr('explore.category')} selected={filters.cat} onSelect={(cat) => setFilters((f) => ({ ...f, cat }))} items={categories} />
            </View>
          )}
        </View>
      ) : (
        <>
          {showVoting ? <Text variant="caption" weight="semibold" tone="muted" numberOfLines={1}>{countryName}</Text> : null}
          {filterCount ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[2] }} testID="explore-active-filters">
              {active.map((f) => (
                <Pressable
                  key={f.key}
                  onPress={() => removeFilter(f.key)}
                  accessibilityRole="button"
                  accessibilityLabel={tr('host.remove', { what: f.label })}
                  testID={`explore-active-${f.key}`}
                  hitSlop={6}
                  style={({ pressed }) => ({ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: t.space[3], paddingRight: t.space[2], borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceRaised, borderWidth: 1, borderColor: t.colors.borderStrong, opacity: pressed ? 0.7 : 1 })}
                >
                  <Text variant="caption" weight="semibold">{f.label}</Text>
                  <Icon name="x" size={15} />
                </Pressable>
              ))}
              {filterCount > 1 ? <Button label={tr('explore.clearFilters')} variant="ghost" size="sm" full={false} onPress={() => setFilters(NO_FILTERS)} testID="explore-clear-filters" /> : null}
            </View>
          ) : null}
          {q ? (
            <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
              {tr('explore.resultsFor', { q })}
            </Text>
          ) : null}
          {first && items.length && !showVoting ? (
            <Text variant="caption" weight="semibold" tone="muted" testID="explore-count" accessibilityLiveRegion="polite">
              {`${first.total} ${noun} · ${filters.city || countryName}`}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );

  const empty = suggesting ? undefined : explore.isError && !first ? (
    <Card>
      <Text>{tr('explore.error')}</Text>
      <Button label={tr('common.retry')} variant="secondary" onPress={() => void explore.refetch()} />
    </Card>
  ) : !first ? (
    <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
  ) : (
    <Card testID="explore-empty">
      <Text weight="bold">{filters.city || country
          ? tr('explore.emptyTitleIn', { what: tr(`explore.noun.${tab}`, { count: 2 }), where: filters.city || countryName })
          : tr('explore.emptyTitle', { what: tr(`explore.noun.${tab}`, { count: 2 }) })}</Text>
      <Text tone="muted">{country ? tr('explore.emptyBodyCountry') : tr('explore.emptyBody')}</Text>
      {filterCount ? <Button label={tr('explore.clearFilters')} variant="secondary" onPress={() => setFilters(NO_FILTERS)} /> : null}
      {country ? <Button label={tr('explore.seeAllCountries')} variant="secondary" onPress={() => chooseCountry('')} /> : null}
    </Card>
  );

  return (
    <SafeAreaView edges={['top']} testID="explore-everything" style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      {showVoting ? (
        <VotingList header={header} q={q} country={country} />
      ) : (
      <FlatList
        data={suggesting ? [] : items}
        keyExtractor={(c) => `${c.type}:${c.id}`}
        contentContainerStyle={{ padding: t.space[4], gap: tab === 'events' ? t.space[4] : t.space[2], paddingBottom: t.space[4] + dock }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderItem={({ item }) => item.type === 'EVENT' ? poster(item) : <ExploreCardView card={item} saved={(saved.data ?? []).includes(`${SAVE_TYPE[item.type]}:${item.id}`)} onPress={() => open(item)} onSave={heart(item)} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (!suggesting && explore.hasNextPage && !explore.isFetchingNextPage) void explore.fetchNextPage();
        }}
        ListFooterComponent={explore.isFetchingNextPage ? <Loader style={{ margin: t.space[4] }} color={t.colors.primary} /> : undefined}
        refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        testID="explore-list"
      />
      )}
      <FiltersSheet
        visible={sheet}
        tab={tab}
        categories={categories}
        cities={first?.cities ?? []}
        country={country}
        countryName={countryName}
        countries={countries.data ?? []}
        onCountry={chooseCountry}
        values={filters}
        onApply={(next) => {
          setFilters(next);
          setSheet(false);
        }}
        onClose={() => setSheet(false)}
      />
    </SafeAreaView>
  );
}
