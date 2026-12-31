import type { PlaceSection } from '@enhakkore/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, FlatList, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { rememberCountry, savedCountry, useCountries, DEFAULT_COUNTRY } from '@/features/explore/data';
import { RailRow, type RailItem } from '@/features/explore/RailCard';
import { CountrySheet } from '@/features/explore/Sheets';
import { Button, Card, FavouriteButton, Icon, ImageWithFallback, OfflineBanner, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { useDockSpace } from '@/ui/dock';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { CATEGORY_ORDER, CategoryRow, categoryIcon } from './CategoryRow';
import { slugOf, toCard, usePlaces, useShowcase, youTubeThumb, type PlaceCard } from './data';
import { TabTopBar } from './TabTopBar';
import { useSaveItem, type SaveState } from './useSaveItem';

/**
 * Experiences — the website's showcase of places: stays, restaurants, attractions
 * and venues, the places Enhakkore genuinely visited, and its latest videos. "All" is
 * rows of picture cards; a category, a search or "View all" opens the full list.
 * No booking, as on the website. Same country choice as Explore (remembered on this phone).
 */

/** How many cards a row holds; the rest is behind "View all". */
const ROW = 10;

export const openPlace = (slug: string, tab?: 'media') => router.push({ pathname: '/experiences/places/[slug]', params: tab ? { slug, tab } : { slug } });

export function ExperiencesScreen() {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const [country, setCountry] = useState(savedCountry);
  const [section, setSection] = useState<PlaceSection | ''>('');
  const [everything, setEverything] = useState(false);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [countrySheet, setCountrySheet] = useState(false);

  const countries = useCountries();
  const show = useShowcase(country);
  const places = usePlaces({ country, section, q });
  const saveOf = useSaveItem('PLACE');
  // Everything on the page: the list, the showcase and each category's row.
  const pull = usePullRefresh(() => qc.refetchQueries({ queryKey: ['xp'], type: 'active' }));

  const first = places.data?.pages[0];
  const total = first?.total ?? 0;
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (places.data?.pages ?? []).flatMap((p) => p?.items ?? []).filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true))).map(toCard);
  }, [places.data]);

  const countryName = country ? countries.data?.find((c) => c.code === country)?.name ?? country : tr('explore.allCountries');
  const listing = !!section || !!q || everything;
  const home = useCallback(() => {
    setSection('');
    setQ('');
    setSearch('');
    setEverything(false);
  }, []);
  // Back from a list returns to the rows, before it leaves the tab.
  useFocusEffect(
    useCallback(() => {
      if (!listing) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        home();
        return true;
      });
      return () => sub.remove();
    }, [listing, home]),
  );

  const chooseCountry = (code: string) => {
    rememberCountry(code);
    setCountry(code);
    setCountrySheet(false);
  };

  const railItem = (p: PlaceCard): RailItem => ({
    key: p.id,
    title: p.name,
    image: p.image,
    line: p.where || undefined,
    count: p.sponsored ? tr('xp.paid') : p.visitedAt ? tr('xp.visited') : undefined,
    // A paid place says so in full, so its card carries no other words beside it.
    action: p.sponsored ? undefined : tr('xp.see'),
    onPress: () => openPlace(p.slug),
    save: saveOf(p.id),
  });

  const featured = show.data?.featured ?? [];
  const featuredIds = new Set(featured.map((p) => p.id));
  const reel: RailItem[] = [
    ...(show.data?.videos ?? []).flatMap((v): RailItem[] => {
      const slug = slugOf(v.place.href);
      return slug ? [{ key: v.url, title: v.title, image: v.poster || youTubeThumb(v.url), line: v.place.name, count: v.place.sponsored ? tr('xp.paid') : tr('xp.videos'), onPress: () => openPlace(slug, 'media') }] : [];
    }),
    ...(show.data?.visits ?? []).filter((p) => !featuredIds.has(p.id)).map(railItem),
  ].slice(0, 12);
  const allPlaces = () => setEverything(true);

  const trouble = places.isError && !first ? (
    <Card>
      <Text>{tr('xp.error')}</Text>
      <Button label={tr('common.retry')} variant="secondary" onPress={() => void places.refetch()} />
    </Card>
  ) : !first ? (
    <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
  ) : total ? null : (
    <Card testID="xp-empty">
      <Text weight="bold">{country ? tr('xp.emptyIn', { where: countryName }) : tr('xp.empty')}</Text>
      {country ? <Button label={tr('explore.seeAllCountries')} variant="secondary" onPress={() => chooseCountry('')} /> : null}
    </Card>
  );
  const count = first ? <Text variant="caption" tone="muted" testID="xp-count">{`${tr('xp.places', { count: total })} · ${countryName}`}</Text> : null;
  const tileWidth = (Math.min(width, 640) - t.space[4] * 2 - t.space[3]) / 2;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      <TabTopBar
        testID="xp-top-bar"
        title={tr('tabs.experiences')}
        search={{ value: search, onChange: setSearch, onSubmit: () => setQ(search.trim()), onClear: () => { setSearch(''); setQ(''); }, placeholder: tr('xp.whereTo'), label: tr('xp.searchPlaceholder'), testID: 'xp-search' }}
        filters={{ label: tr('explore.countryButton', { country: countryName }), onPress: () => setCountrySheet(true), on: country !== DEFAULT_COUNTRY, testID: 'xp-country' }}
        action={{ icon: 'heart', label: tr('me.items.saved.label'), onPress: () => router.push('/account/saved' as never), testID: 'xp-saved' }}
      />
      <CategoryRow
        selected={section}
        onSelect={(key) => {
          setEverything(false);
          setSection(key);
        }}
      />
      {listing ? (
        <FlatList
          // A new list starts at its top.
          key={`${section}:${q}:${country}`}
          data={items}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={{ gap: t.space[3] }}
          contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: t.space[4] + dock }}
          ListHeaderComponent={
            <View style={{ gap: 2 }}>
              {q || !section ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1] }}>
                  {/* "All" already looks chosen above, so the way back to the rows is here. */}
                  <BackButton onPress={home} />
                  <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{q ? tr('xp.resultsFor', { q }) : tr('xp.allPlaces')}</Text>
                </View>
              ) : null}
              {count}
            </View>
          }
          ListEmptyComponent={trouble ?? undefined}
          renderItem={({ item }) => <Tile place={item} width={tileWidth} save={saveOf(item.id)} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (places.hasNextPage && !places.isFetchingNextPage) void places.fetchNextPage();
          }}
          ListFooterComponent={places.isFetchingNextPage ? <Loader style={{ margin: t.space[4] }} color={t.colors.primary} /> : undefined}
          refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
          keyboardShouldPersistTaps="handled"
          testID="xp-list"
        />
      ) : (
        <ScrollView testID="xp-rows" keyboardShouldPersistTaps="handled" refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingTop: t.space[3], paddingBottom: t.space[4] + dock, gap: t.space[4] }}>
          {trouble ? <View style={{ paddingHorizontal: t.space[4] }}>{trouble}</View> : null}
          <RailRow testID="xp-featured" icon="star" title={tr('xp.featured')} items={featured.map(railItem)} />
          {CATEGORY_ORDER.map((key) => <SectionRow key={key} section={key} country={country} toItem={railItem} onAll={() => setSection(key)} />)}
          <RailRow testID="xp-videos" icon="play" title={tr('xp.visits')} items={reel} />
          {total ? (
            <View style={{ paddingHorizontal: t.space[4], gap: t.space[2], alignItems: 'center' }}>
              <Button label={tr('xp.allPlaces')} variant="secondary" onPress={allPlaces} testID="xp-all" />
              {count}
            </View>
          ) : null}
        </ScrollView>
      )}
      <CountrySheet visible={countrySheet} countries={countries.data ?? []} selected={country} onPick={chooseCountry} onClose={() => setCountrySheet(false)} />
    </SafeAreaView>
  );
}

/** One category's newest places, two cards and a third of the next. Nothing while it has none. */
function SectionRow({ section, country, toItem, onAll }: { section: PlaceSection; country: string; toItem: (p: PlaceCard) => RailItem; onAll: () => void }) {
  const { t: tr } = useTranslation();
  const places = usePlaces({ country, section, q: '' });
  const items = (places.data?.pages[0]?.items ?? []).slice(0, ROW).map((p) => toItem(toCard(p)));
  return <RailRow testID={`xp-row-${section}`} icon={categoryIcon(section)} title={tr(`xp.short.${section}`)} items={items} onAll={onAll} />;
}

/** `gold` marks what is paid for; `verified` is green in every theme. */
export function Badge({ label, gold, verified, icon, style }: { label: string; gold?: boolean; verified?: boolean; icon?: IconName; style?: object }) {
  const t = useTheme();
  const ink = gold ? t.colors.onHighlight : verified ? t.colors.success : t.colors.headerAccent;
  return (
    <View style={[{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: gold ? t.colors.highlight : verified ? t.colors.successSurface : t.colors.header }, style]}>
      {icon ? <Icon name={icon} size={12} color={ink} /> : null}
      <Text variant="caption" weight="bold" style={{ fontSize: 10.5, color: ink }}>{label}</Text>
    </View>
  );
}

function Tile({ place, width, save }: { place: PlaceCard; width: number; save?: SaveState }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <View style={{ width }}>
      <PressableScale onPress={() => openPlace(place.slug)} accessibilityRole="link" accessibilityLabel={[place.name, place.category, place.where, place.sponsored ? tr('xp.paid') : null].filter(Boolean).join('. ')} testID="xp-card" scaleTo={t.motion.scale.card}>
        <ImageWithFallback uri={place.image} width={width} ratio="poster" radius={15} fallbackIcon="map-pin" recyclingKey={place.id}>
          <View style={{ position: 'absolute', left: 8, top: 8, gap: 4 }}>
            {place.visitedAt ? <Badge label={tr('xp.visited')} icon="check" /> : null}
            {place.sponsored ? <Badge label={tr('xp.paid')} gold /> : null}
          </View>
        </ImageWithFallback>
        <Text weight="bold" numberOfLines={1} style={{ marginTop: 6 }}>{place.name}</Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>{[place.category, place.where].filter(Boolean).join(' · ')}</Text>
      </PressableScale>
      {save ? <FavouriteButton variant="overlay" size="sm" saved={save.on} onToggle={save.toggle} label={save.on ? tr('explore.unsave', { title: place.name }) : tr('explore.save', { title: place.name })} testID="xp-save" style={{ position: 'absolute', right: 8, top: 8 }} /> : null}
    </View>
  );
}
