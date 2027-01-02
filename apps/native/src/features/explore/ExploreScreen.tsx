import Ionicons from '@expo/vector-icons/Ionicons';
import type { ExploreCard, ExploreTab } from '@enhakkore/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { useSession } from '@/core/session/SessionProvider';
import { Button, Card, Icon, OfflineBanner, Text, useTheme } from '@/ui';
import { useDockSpace } from '@/ui/dock';
import { Loader } from '@/ui/Loader';
import { LandingMark } from '@/ui/Logo';
import { PullRefresh } from '@/ui/PullRefresh';
import { SectionPager } from '@/ui/SectionPager';
import { SectionTabs } from '@/ui/SectionTabs';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { RecapFeed } from '../recaps/RecapFeed';
import { useVotingList } from '../voting/data';
import { ExploreList, type ListStart } from './ExploreList';
import { YourCommunities, yourCommunities } from './YourCommunities';
import { EventRow } from './EventPoster';
import { Featured, RailRow, useRailItem, useVoteItem, type RailItem } from './RailCard';
import { openAppPath } from './appPath';
import { SAVE_TYPE, rememberCountry, savedCountry, useCountries, useExplore, usePrefetchTabs, useSavedIds, useToggleSaved } from './data';

type Section = 'recaps' | ExploreTab;
const SECTIONS: Section[] = ['recaps', 'activities', 'communities', 'events'];
/** Recaps comes first in the row, but Explore opens on what there is to do. */
const OPENS_ON = SECTIONS.indexOf('activities');
/** How many cards a row holds; the rest is behind "View all". */
const ROW = 10;

/**
 * Explore, the app's first screen: Recaps, Activities, Communities and Events side by side,
 * each a swipe away. Activities, communities and events are rows of picture cards;
 * a row's "View all" and the search open everything (ExploreList) with its filters.
 */
export function ExploreScreen({ open, asked }: { /** The section a link opens ("Find a community"). */ open?: string; /** Changes with every such link, so the same one works twice. */ asked?: string } = {}) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [at, setAt] = useState(OPENS_ON);
  const [country, setCountry] = useState(savedCountry);
  const [list, setList] = useState<ListStart | null>(null);
  const progress = useSharedValue(OPENS_ON);
  usePrefetchTabs(country);
  const section = SECTIONS[at];
  useEffect(() => {
    const wanted = SECTIONS.indexOf(open as Section);
    if (wanted < 0) return;
    setList(null);
    setAt(wanted);
  }, [open, asked]);
  const searchTab: ExploreTab = section === 'recaps' ? 'activities' : section;
  const items = useMemo(() => SECTIONS.map((k) => [k, k === 'recaps' ? tr('recaps.title') : tr(`explore.tabs.${k}`)] as [Section, string]), [tr]);
  const chooseCountry = (code: string) => {
    rememberCountry(code);
    setCountry(code);
  };
  const page = { country, onCountry: chooseCountry, onAll: setList };
  // The logo and Football make room for the search on Recaps, following the finger.
  const mark = useAnimatedStyle(() => { const p = interpolate(progress.value, [0, 1], [0, 1], 'clamp'); return { width: 44 * p, opacity: p }; });
  const ball = useAnimatedStyle(() => { const p = interpolate(progress.value, [0, 1], [0, 1], 'clamp'); return { width: 42 * p, opacity: p }; });
  const onRecaps = section === 'recaps';

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }}>
      <SafeAreaView edges={['top']} style={{ flex: 1 }} aria-hidden={!!list}>
        <OfflineBanner />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space[4], paddingTop: t.space[2] }} testID="explore-top-bar">
          <Animated.View accessible={!onRecaps} accessibilityRole="header" accessibilityLabel={tr('tabs.explore')} testID="explore-mark" style={[{ overflow: 'hidden' }, mark]}>
            <LandingMark size={34} />
          </Animated.View>
          <View style={{ flex: 1, height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', marginRight: 6, backgroundColor: t.colors.surfaceRaised }}>
            <Pressable
              onPress={() => setList({ tab: searchTab, searching: true })}
              accessibilityRole="search"
              accessibilityLabel={tr('explore.searchShort')}
              testID="explore-search-button"
              style={({ pressed }) => ({ flex: 1, height: 42, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 14, opacity: pressed ? 0.7 : 1 })}
            >
              <Icon name="search" size={19} />
              <Text tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1 }}>{tr('explore.searchShort')}</Text>
            </Pressable>
            {/* Categories, place and date, one tap away (they are no longer a row on the page). */}
            <Pressable onPress={() => setList({ tab: searchTab, filtering: true })} accessibilityRole="button" accessibilityLabel={tr('explore.filters')} testID="explore-search-filters" hitSlop={3} style={({ pressed }) => ({ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Icon name="sliders-horizontal" size={19} />
            </Pressable>
          </View>
          <Animated.View style={[{ overflow: 'hidden' }, ball]} aria-hidden={onRecaps} pointerEvents={onRecaps ? 'none' : 'auto'}>
            <TopIcon icon="football-outline" label={tr('football.title')} testID="explore-football" onPress={() => router.push('/predictions' as never)} />
          </Animated.View>
          <TopIcon icon="add" label={tr('host.banner.title')} testID="explore-create" onPress={() => router.push('/host' as never)} />
          <TopIcon icon="person-circle-outline" label={tr('tabs.me')} testID="account-button" onPress={() => router.push('/me')} />
        </View>
        <View style={{ paddingHorizontal: t.space[4] }}>
          <SectionTabs label={tr('tabs.explore')} items={items} selected={section} onSelect={(k) => setAt(SECTIONS.indexOf(k))} progress={progress} />
        </View>
        <SectionPager
          testID="explore-pager"
          index={at}
          onIndex={setAt}
          progress={progress}
          pages={[
            { key: 'recaps', render: () => <RecapFeed /> },
            { key: 'activities', render: () => <Activities {...page} /> },
            { key: 'communities', render: () => <Communities {...page} /> },
            { key: 'events', render: () => <Events {...page} /> },
          ]}
        />
      </SafeAreaView>
      {list ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
          {list.mine ? <YourCommunities onClose={() => setList(null)} /> : <ExploreList start={list} country={country} onCountry={chooseCountry} onClose={() => setList(null)} />}
        </View>
      ) : null}
    </View>
  );
}

function TopIcon({ icon, label, onPress, testID }: { icon: 'add' | 'football-outline' | 'person-circle-outline'; label: string; onPress: () => void; testID: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      {icon === 'add' ? (
        <View style={{ width: 27, height: 27, borderRadius: 8, borderWidth: 1.8, borderColor: t.colors.text, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="add" size={20} color={t.colors.text} />
        </View>
      ) : (
        <Ionicons name={icon} size={icon === 'football-outline' ? 25 : 28} color={t.colors.text} />
      )}
    </Pressable>
  );
}

/* ---------------------------------- pages ---------------------------------- */

interface PageProps {
  country: string;
  onCountry: (code: string) => void;
  onAll: (start: ListStart) => void;
}

const keyOf = (c: ExploreCard) => `${c.type}:${c.id}`;
const ofPage = (query: ReturnType<typeof useExplore>): ExploreCard[] => query.data?.pages[0]?.items ?? [];

/** Cards for rows: opening, hearts, and each card in one row only. */
function useCards() {
  const { status } = useSession();
  const saved = useSavedIds();
  const toggle = useToggleSaved();
  const item = useRailItem();
  const open = (c: ExploreCard) => void openAppPath(c.href, router);
  const shown = new Set<string>();
  const take = (cards: ExploreCard[], max = ROW): RailItem[] => {
    const out: RailItem[] = [];
    for (const c of cards) {
      if (out.length >= max) break;
      if (shown.has(keyOf(c))) continue;
      shown.add(keyOf(c));
      const type = SAVE_TYPE[c.type];
      out.push(item(c, () => open(c), status === 'signedIn' && type ? { on: (saved.data ?? []).includes(`${type}:${c.id}`), toggle: () => toggle.mutate({ type, id: c.id }) } : undefined));
    }
    return out;
  };
  return { open, take, shown };
}

function useVotes(country: string) {
  const voting = useVotingList('', country, '');
  const vote = useVoteItem();
  const items = (voting.data?.open ?? []).slice(0, ROW).map((c) => vote(c, () => router.push(`/voting/${c.slug}` as never)));
  return { voting, items };
}

function useCountryName(country: string): string {
  const { t: tr } = useTranslation();
  const countries = useCountries();
  return country ? countries.data?.find((c) => c.code === country)?.name ?? country : tr('explore.allCountries');
}

/** One page of rows, with its loading, trouble and nothing-yet states. */
function Rows({ tab, main, country, onCountry, refetch, children }: { tab: ExploreTab; main: ReturnType<typeof useExplore>; country: string; onCountry: (code: string) => void; refetch: () => Promise<unknown>; children: ReactNode }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const dock = useDockSpace();
  const pull = usePullRefresh(refetch);
  const where = useCountryName(country);
  const first = main.data?.pages[0];
  const side = { marginHorizontal: t.space[4] };
  return (
    <ScrollView testID={`explore-page-${tab}`} refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingTop: t.space[3], paddingBottom: t.space[4] + dock, gap: t.space[4] }}>
      {!first ? (
        main.isError ? (
          <Card style={side}>
            <Text>{tr('explore.error')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void main.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )
      ) : first.items.length ? null : (
        <Card testID="explore-empty" style={side}>
          <Icon name={tab === 'events' ? 'ticket' : tab === 'communities' ? 'users' : 'calendar'} size={28} />
          <Text weight="bold">{country ? tr('explore.emptyTitleIn', { what: tr(`explore.noun.${tab}`, { count: 2 }), where }) : tr('explore.emptyTitle', { what: tr(`explore.noun.${tab}`, { count: 2 }) })}</Text>
          <Text tone="muted">{tab === 'activities' ? tr('explore.emptyStart') : country ? tr('explore.emptyBodyCountry') : tr('explore.emptyBody')}</Text>
          <Button label={tr('host.banner.title')} size="lg" icon="plus" onPress={() => router.push('/host' as never)} testID="explore-empty-create" />
          {country ? <Button label={tr('explore.seeAllCountries')} variant="secondary" onPress={() => onCountry('')} /> : null}
        </Card>
      )}
      {children}
    </ScrollView>
  );
}

function Activities({ country, onCountry, onAll }: PageProps) {
  const { t: tr } = useTranslation();
  const { user } = useSession();
  const city = user?.city?.trim() ?? '';
  const here = country ? { country } : {};
  const main = useExplore({ tab: 'activities', ...here });
  const soon = useExplore({ tab: 'activities', ...here, view: 'upcoming' });
  const near = useExplore({ tab: 'activities', ...here, ...(city ? { city } : {}) });
  const events = useExplore({ tab: 'events', ...here });
  const world = useExplore({ tab: 'activities' });
  const { voting, items: votes } = useVotes(country);
  const countryName = useCountryName(country);
  const { open, take, shown } = useCards();

  const all = ofPage(main);
  // Up to four with a picture of their own, leaving at least half for the rows.
  const pictures = new Set<string>();
  const featured = all.filter((c) => c.image && !pictures.has(c.image) && pictures.add(c.image)).slice(0, Math.max(1, Math.min(4, Math.floor(all.length / 2))));
  featured.forEach((c) => shown.add(keyOf(c)));
  const upcoming = take(ofPage(soon));
  const around = city ? take(ofPage(near)) : [];
  const eventCards = take(ofPage(events));
  const more = take(all);
  const elsewhere = country ? take(ofPage(world).filter((c) => c.global || c.country !== countryName)) : [];
  const tab = 'activities' as const;

  return (
    <Rows tab={tab} main={main} country={country} onCountry={onCountry} refetch={() => Promise.all([main.refetch(), soon.refetch(), events.refetch(), world.refetch(), voting.refetch(), ...(city ? [near.refetch()] : [])])}>
      <Featured cards={featured} onOpen={open} />
      <RailRow testID="row-upcoming" icon="calendar" title={tr('explore.upcoming')} items={upcoming} onAll={() => onAll({ tab, show: 'upcoming', title: tr('explore.upcoming') })} />
      <RailRow testID="row-around" icon="map-pin" title={tr('explore.aroundYou')} items={around} onAll={() => onAll({ tab, city, title: tr('explore.aroundYou') })} />
      <RailRow testID="row-vote" icon="circle-check" title={tr('explore.voteNow')} items={votes} onAll={() => onAll({ tab: 'events', show: 'voting', title: tr('explore.voteNow') })} />
      <EventRow small testID="row-events" icon="ticket" title={tr('explore.tabs.events')} items={eventCards} onAll={() => onAll({ tab: 'events', title: tr('explore.tabs.events') })} />
      <RailRow testID="row-more" icon="users" title={tr('explore.moreToJoin')} items={more} onAll={() => onAll({ tab, title: tr('explore.tabs.activities') })} />
      <RailRow testID="row-world" icon="globe" title={tr('explore.aroundWorld')} items={elsewhere} onAll={() => onAll({ tab, country: '', title: tr('explore.aroundWorld') })} />
    </Rows>
  );
}

function Communities({ country, onCountry, onAll }: PageProps) {
  const { t: tr } = useTranslation();
  const { status } = useSession();
  const main = useExplore({ tab: 'communities', ...(country ? { country } : {}) });
  // The same list as Chats, so a community joined there is here too.
  const chats = useQuery({ queryKey: ['chats', 'groups'], queryFn: () => api.chats.groups(), staleTime: 5_000, enabled: status === 'signedIn' });
  // A change that came while another screen was in front is loaded on coming back.
  const qc = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      void qc.refetchQueries({ queryKey: ['chats', 'groups'], type: 'active', predicate: (q) => q.state.isInvalidated }, { cancelRefetch: false });
    }, [qc]),
  );
  const { take, shown } = useCards();
  const mine = yourCommunities(chats.data?.items);
  mine.forEach((g) => shown.add(`COMMUNITY:${g.subjectId}`));
  const yours: RailItem[] = mine.slice(0, ROW).map((g) => ({ key: g.subjectId, title: g.title, image: g.image, action: tr('explore.open'), onPress: () => void openAppPath(g.href, router) }));
  const all = ofPage(main);
  const popular = take([...all].sort((a, b) => b.count - a.count));
  const more = take(all, all.length);
  const everything = () => onAll({ tab: 'communities', title: tr('explore.tabs.communities') });
  return (
    <Rows tab="communities" main={main} country={country} onCountry={onCountry} refetch={() => Promise.all([main.refetch(), ...(status === 'signedIn' ? [chats.refetch()] : [])])}>
      <RailRow testID="row-yours" icon="users" title={tr('explore.yours')} items={yours} onAll={() => onAll({ tab: 'communities', mine: true, title: tr('explore.yours') })} />
      <RailRow testID="row-popular" icon="star" title={tr('explore.popular')} items={popular} />
      <RailRow testID="row-more" icon="user-plus" title={tr('explore.moreToJoin')} items={more} onAll={everything} />
    </Rows>
  );
}

function Events({ country, onCountry, onAll }: PageProps) {
  const { t: tr } = useTranslation();
  const main = useExplore({ tab: 'events', ...(country ? { country } : {}) });
  const { voting, items: votes } = useVotes(country);
  const { take } = useCards();
  const all = ofPage(main);
  const soon = take(all, all.length);
  return (
    <Rows tab="events" main={main} country={country} onCountry={onCountry} refetch={() => Promise.all([main.refetch(), voting.refetch()])}>
      <EventRow testID="row-soon" icon="calendar" title={tr('explore.comingSoon')} items={soon} onAll={() => onAll({ tab: 'events', title: tr('explore.comingSoon') })} />
      <RailRow testID="row-vote" icon="circle-check" title={tr('explore.voteNow')} items={votes} onAll={() => onAll({ tab: 'events', show: 'voting', title: tr('explore.voteNow') })} />
    </Rows>
  );
}
