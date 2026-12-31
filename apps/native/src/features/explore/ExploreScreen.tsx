import Ionicons from '@expo/vector-icons/Ionicons';
import type { ExploreCard, ExploreTab } from '@enhakkore/api-client';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openAppPath } from './appPath';
import { useSession } from '@/core/session/SessionProvider';
import { Button, Card, IconButton, OfflineBanner, SearchField, Text, useTheme } from '@/ui';
import { LandingMark } from '@/ui/Logo';
import { Chips, UnderlineTabs } from './Chips';
import { ExploreCardView } from './ExploreCardView';
import { CountrySheet, FiltersSheet, NO_FILTERS, dayLabel, filtersFor, showOptions, type FilterValues } from './Sheets';
import { SAVE_TYPE, clearRecentSearches, flag, recentSearches, rememberCountry, rememberSearch, savedCountry, useCountries, useExplore, usePrefetchTabs, useSavedIds, useToggleSaved, type ExploreFilters } from './data';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { RecapFeed } from '../recaps/RecapFeed';
import { VotingList } from '../voting/VotingList';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** Typing pauses this long before results update (fast enough to feel live, slow enough not to flood the server). */
export const SEARCH_DEBOUNCE_MS = 350;

/**
 * Explore — the app's first screen, matching the website's Explore:
 * Activities, Communities and Events by country (Tanzania until the member
 * picks another), with category chips, search and hearts. Discover, Upcoming,
 * Recaps (and All events / Voting) live in Filters with country, city and date,
 * so the screen itself shows only the tabs, the categories and the cards.
 */
export function ExploreScreen() {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const { status } = useSession();
  const [tab, setTab] = useState<ExploreTab>('activities');
  const [country, setCountry] = useState(savedCountry);
  const [cat, setCat] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<FilterValues>(NO_FILTERS);
  const [sheet, setSheet] = useState<'country' | 'filters' | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);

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
      ...(cat ? { cat } : {}),
      ...(filters.city ? { city: filters.city } : {}),
      ...(q ? { q } : {}),
      ...(filters.from && tab !== 'communities' ? { from: filters.from } : {}),
      ...(filters.past && tab === 'events' ? { when: 'all' as const } : {}),
      ...(tab === 'activities' && filters.show === 'upcoming' ? { view: 'upcoming' as const } : {}),
    }),
    [tab, country, cat, filters, q],
  );
  const showRecaps = tab === 'activities' && filters.show === 'recaps';
  const showVoting = tab === 'events' && filters.show === 'voting';
  // In search, nothing is listed until there is something to look for: recent searches and categories come first.
  const suggesting = searchOpen && !q && !cat;
  const explore = useExplore(query);
  usePrefetchTabs(country);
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

  /** The filters in use, each a chip that removes itself. */
  const active = useMemo(() => {
    const list: { key: keyof FilterValues; label: string }[] = [];
    const show = showOptions(tab, tr).find((o) => o.key && o.key === filters.show);
    if (show) list.push({ key: 'show', label: show.label });
    if (filters.city) list.push({ key: 'city', label: filters.city });
    if (filters.from && tab !== 'communities') list.push({ key: 'from', label: `${tr('explore.fromDate')}: ${dayLabel(filters.from, tr, i18n.language)}` });
    if (filters.past && tab === 'events') list.push({ key: 'past', label: tr('explore.includePast') });
    return list;
  }, [filters, tab, tr, i18n.language]);
  const filterCount = active.length;
  const removeFilter = (key: keyof FilterValues) => setFilters((f) => ({ ...f, [key]: key === 'past' ? false : '' }));

  const chooseTab = (next: ExploreTab) => {
    setTab(next);
    setCat('');
    // A filter that does not apply to the new tab (Recaps, Voting, a date for communities) is dropped.
    setFilters((f) => filtersFor(next, f));
  };
  const chooseCountry = (code: string) => {
    rememberCountry(code);
    setCountry(code);
    setFilters((f) => ({ ...f, city: '' }));
    setSheet(null);
  };
  const openSearch = () => {
    setRecent(recentSearches());
    // Recaps cannot be searched: search starts from Discover.
    if (filters.show === 'recaps') setFilters((f) => ({ ...f, show: '' }));
    setSearchOpen(true);
  };
  const closeSearch = () => {
    setSearch('');
    setQ('');
    setSearchOpen(false);
  };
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

  const searchLabel = tr('explore.searchPlaceholder', { what: tr(`explore.noun.${tab}`, { count: 2 }) });
  const filterButton = (
    <IconButton
      icon="sliders-horizontal"
      label={filterCount ? tr('explore.filtersOn', { count: filterCount }) : tr('explore.filters')}
      onPress={() => setSheet('filters')}
      variant="filled"
      size={searchOpen ? 'sm' : 'md'}
      badge={filterCount || undefined}
      selected={filterCount > 0}
      testID="explore-filters"
    />
  );
  const categoryItems = [{ key: '', label: tr('explore.all'), count: first?.all }, ...(first?.chips ?? []).filter((c) => c.count > 0 || c.key === cat || tab !== 'events').map((c) => ({ key: c.key, label: c.label, count: c.count }))];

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
    // The agreed top row: the Enhakkore logo, then Create, Search and the account.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }} testID="explore-top-bar">
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <LandingMark size={34} />
        </View>
        <Text variant="heading" weight="bold" accessibilityRole="header" accessibilityLabel={tr('tabs.explore')} numberOfLines={1} style={{ flexShrink: 1 }} testID="explore-brand">
          Enhakkore
        </Text>
      </View>
      <TopIcon icon="add" label={tr('host.banner.title')} testID="explore-create" onPress={() => router.push('/host' as never)} />
      <TopIcon icon="search" label={searchLabel} testID="explore-search-button" onPress={openSearch} />
      <TopIcon icon="person-outline" label={tr('tabs.me')} testID="account-button" onPress={() => router.push('/me')} />
    </View>
  );

  const header = (
    <View style={{ gap: t.space[3], paddingBottom: t.space[3] }}>
      {topRow}

      <UnderlineTabs
        label={tr('tabs.explore')}
        selected={tab}
        onSelect={chooseTab}
        items={[
          ['activities', tr('explore.tabs.activities')],
          ['communities', tr('explore.tabs.communities')],
          ['events', tr('explore.tabs.events')],
        ]}
      />

      {suggesting ? (
        <View style={{ gap: t.space[4] }} testID="explore-suggestions">
          {recent.length ? (
            <View style={{ gap: t.space[1] }} testID="explore-recent">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text variant="label" tone="muted" accessibilityRole="header">{tr('explore.recentSearches')}</Text>
                <Button label={tr('common.clear')} variant="ghost" size="sm" full={false} onPress={() => { clearRecentSearches(); setRecent([]); }} testID="explore-recent-clear" />
              </View>
              {recent.map((r) => (
                <Pressable key={r} onPress={() => runSearch(r)} accessibilityRole="button" accessibilityLabel={r} testID="explore-recent-item" style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: pressed ? 0.6 : 1 })}>
                  <Ionicons name="time-outline" size={20} color={t.colors.textMuted} />
                  <Text numberOfLines={1} style={{ flex: 1 }}>{r}</Text>
                  <Ionicons name="arrow-up-outline" size={18} color={t.colors.textFaint} style={{ transform: [{ rotate: '-45deg' }] }} />
                </Pressable>
              ))}
            </View>
          ) : null}
          {showRecaps || showVoting || !first?.chips?.length ? null : (
            <View style={{ gap: t.space[2] }}>
              <Text variant="label" tone="muted" accessibilityRole="header">{tr('explore.category')}</Text>
              <Chips label={tr('explore.category')} selected={cat} onSelect={setCat} items={categoryItems.slice(1)} />
            </View>
          )}
        </View>
      ) : (
        <>
          {/* Categories, with Filters at the end of the same row. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {showRecaps || showVoting ? (
                <Text variant="label" tone="muted" numberOfLines={1}>{country ? `${flag(country)} ${countryName}` : `🌍 ${countryName}`}</Text>
              ) : (
                <Chips label={tr('explore.category')} selected={cat} onSelect={setCat} items={categoryItems} />
              )}
            </View>
            {searchOpen ? null : filterButton}
          </View>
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
                  <Ionicons name="close" size={16} color={t.colors.text} />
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
          {first && items.length && !showRecaps && !showVoting ? (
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
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      {showRecaps ? (
        <RecapFeed header={header} />
      ) : showVoting ? (
        <VotingList header={header} q={q} country={country} />
      ) : (
      <FlatList
        data={suggesting ? [] : items}
        keyExtractor={(c) => `${c.type}:${c.id}`}
        contentContainerStyle={{ padding: t.space[4], gap: t.space[2] }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderItem={({ item }) => <ExploreCardView card={item} saved={(saved.data ?? []).includes(`${SAVE_TYPE[item.type]}:${item.id}`)} onPress={() => open(item)} onSave={heart(item)} />}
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
      <CountrySheet visible={sheet === 'country'} countries={countries.data ?? []} selected={country} onPick={chooseCountry} onClose={() => setSheet(null)} />
      <FiltersSheet
        visible={sheet === 'filters'}
        tab={tab}
        cities={first?.cities ?? []}
        countryChosen={!!country}
        country={{ label: countryName, flag: country ? flag(country) : '🌍' }}
        onCountry={() => setSheet('country')}
        values={filters}
        searching={searchOpen}
        onApply={(next) => {
          setFilters(next);
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />
    </SafeAreaView>
  );
}

/** A round 44-point button in the top row (Create, Search), its outline in the theme's border colour. */
/** A plain outline icon in the top row, as in the agreed mockup. Create's plus sits in a rounded square. */
function TopIcon({ icon, label, onPress, testID, selected = false }: { icon: 'add' | 'search' | 'person-outline'; label: string; onPress: () => void; testID: string; selected?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      testID={testID}
      hitSlop={4}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: selected ? t.colors.surfaceRaised : 'transparent', opacity: pressed ? 0.6 : 1 })}
    >
      {icon === 'add' ? (
        <View style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: t.colors.text, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="add" size={20} color={t.colors.text} />
        </View>
      ) : (
        <Ionicons name={icon} size={icon === 'person-outline' ? 27 : 26} color={t.colors.text} />
      )}
    </Pressable>
  );
}
