import type { TripListing } from '@enhakkore/api-client';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sized } from '@/core/images';
import { openLink } from '@/core/links';
import { Button, Card, FilterChips, HeaderPanel, Icon, OfflineBanner, PressableScale, Text, useTheme } from '@/ui';
import { useDockSpace } from '@/ui/dock';
import { GutterContext } from '@/ui/layout';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { TabTopBar } from '../experiences/TabTopBar';
import { TRAVEL_TABS, cardDates, leadPrice, tripLength, tripWhatsApp, useSite, useTrips, type TravelTab } from './data';
import { TripCover } from './TripCover';

/**
 * Travel, as on the website: Upcoming and Completed group trips, and a way to
 * plan a private trip. Every figure (dates, seats, prices) comes from the trip
 * itself; nothing is estimated here. The search looks through the trips on the
 * page, which are all there are.
 */
export function TravelScreen() {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [tab, setTab] = useState<TravelTab>('upcoming');
  const [search, setSearch] = useState('');
  const trips = useTrips(tab);
  const site = useSite();
  const pull = usePullRefresh(trips.refetch);
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const privateWa = tripWhatsApp(site.data, null, 'privateTrip');
  const generalWa = tripWhatsApp(site.data, null, 'general');

  const footer = (
    <HeaderPanel style={{ marginTop: t.space[4], borderRadius: 16, padding: t.space[5], gap: t.space[3] }}>
      <Text variant="caption" weight="bold" style={{ color: t.colors.headerAccent }}>{tr('travel.privateKicker')}</Text>
      <Text variant="heading" weight="bold" style={{ color: t.colors.onImage }}>{tr('travel.privateTitle')}</Text>
      <Text style={{ color: t.colors.onImage, opacity: 0.8 }}>{tr('travel.privateBody')}</Text>
      {privateWa ? <Button label={tr('travel.planOnWhatsApp')} onPress={() => void openLink(privateWa, router)} /> : null}
      <Button label={tr('travel.sendRequest')} variant="secondary" onPress={() => router.push('/private-trips' as never)} testID="private-trip-start" />
    </HeaderPanel>
  );

  const all = trips.data?.items ?? [];
  const words = search.trim().toLowerCase();
  const list = words ? all.filter((x) => [x.title, x.subtitle, x.destinationLabel, x.summary].some((s) => s?.toLowerCase().includes(words))) : all;
  let empty: ReactElement;
  if (trips.isPending) empty = <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />;
  else if (trips.isError && !trips.data)
    empty = (
      <Card>
        <Text>{tr('travel.error')}</Text>
        <Button label={tr('common.retry')} variant="secondary" onPress={() => void trips.refetch()} />
      </Card>
    );
  else if (all.length)
    empty = (
      <Card testID="travel-no-match">
        <Text weight="semibold">{tr('travel.noMatch')}</Text>
        <Button label={tr('explore.clearSearch')} variant="secondary" onPress={() => setSearch('')} />
      </Card>
    );
  else
    empty = (
      <Card>
        <Text variant="heading">{tab === 'completed' ? tr('travel.emptyCompleted') : tr('travel.emptyUpcoming')}</Text>
        <Text tone="muted">{tr('travel.emptyBody')}</Text>
        {generalWa ? <Button label={tr('travel.messageUs')} variant="secondary" onPress={() => void openLink(generalWa, router)} /> : null}
      </Card>
    );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      <TabTopBar
        testID="travel-top-bar"
        title={tr('tabs.travel')}
        search={{ value: search, onChange: setSearch, onClear: () => setSearch(''), placeholder: tr('xp.whereTo'), label: tr('travel.searchTrips'), testID: 'travel-search' }}
        action={{ icon: 'ticket', label: tr('bookings.trips.title'), onPress: () => router.push('/account/trips' as never), testID: 'travel-my-trips' }}
      />
      <FlatList
        data={list}
        keyExtractor={(trip) => trip.slug}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: t.space[4] + dock }}
        ListHeaderComponent={
          <GutterContext.Provider value={t.space[4]}>
            <FilterChips label={tr('tabs.travel')} items={TRAVEL_TABS.map((key) => ({ key, label: tr(`travel.tab.${key}`) }))} selected={tab} onSelect={setTab} testID="travel-tab" />
          </GutterContext.Provider>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderItem={({ item }) => <TripCard trip={item} locale={locale} />}
        refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
        testID="travel-list"
      />
    </SafeAreaView>
  );
}

/** One trip: a tall picture with the places left, when and how long, where, the price and one button. */
function TripCard({ trip, locale }: { trip: TripListing; locale: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const next = trip.nextDeparture;
  const dates = cardDates(trip, locale);
  const length = tripLength(tr, trip.durationDays, trip.durationNights);
  const seats = next ? (next.seatsLeft > 0 ? tr('travel.seatsLeft', { count: next.seatsLeft }) : tr('travel.full')) : null;
  const badge = trip.isPast ? tr('travel.completedTrip') : seats ?? tr('travel.groupTrip');
  const button = (trip.isPast ? tr('travel.seeTrip') : tr('travel.viewPackage')).replace(/\s*→$/, '');
  return (
    <PressableScale
      onPress={() => router.push(`/travel/${encodeURIComponent(trip.slug)}`)}
      accessibilityRole="link"
      accessibilityLabel={[trip.title, dates, length, trip.destinationLabel, badge, trip.isPast ? null : `${leadPrice(trip, next)} ${tr('travel.perPerson')}`].filter(Boolean).join('. ')}
      testID="trip-card"
      scaleTo={t.motion.scale.card}
      style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}
    >
      <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: t.colors.surfaceRaised }}>
        <TripCover uri={sized(trip.heroImage, 430)} slug={trip.slug} label={trip.destinationLabel} />
        <View style={{ position: 'absolute', left: 12, top: 12, borderRadius: 8, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4 }}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.colors.scrim }} />
          <Text variant="caption" weight="bold" style={{ color: t.colors.onImage }}>{badge}</Text>
        </View>
      </View>
      <View style={{ padding: t.space[4], gap: 6 }}>
        {trip.destinationLabel ? <Text variant="caption" tone="muted">{trip.destinationLabel}</Text> : null}
        <Text variant="heading" weight="bold">{trip.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <Icon name="calendar" size={17} color={t.colors.textMuted} />
          <Text style={{ flex: 1 }}>
            {dates ? <Text weight="semibold">{`${dates}  `}</Text> : null}
            <Text tone="muted">{length}</Text>
          </Text>
        </View>
        {/* On a narrow phone, or with big text, the button moves under the price: the price is never cut. */}
        <View testID="trip-card-price" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: t.space[3], marginTop: t.space[2] }}>
          <View style={{ flexGrow: 1, flexShrink: 0 }}>
            {!trip.isPast ? (
              <>
                <Text weight="bold" style={{ fontSize: 19, lineHeight: 25 }}>{leadPrice(trip, next)}</Text>
                <Text variant="caption" tone="muted">{tr('travel.perPerson')}</Text>
              </>
            ) : null}
          </View>
          {/* The whole card opens the trip; this says so. */}
          <View style={{ minHeight: 44, paddingHorizontal: t.space[4], borderRadius: t.radius.button, alignItems: 'center', justifyContent: 'center', backgroundColor: trip.isPast ? 'transparent' : t.colors.highlight, borderWidth: trip.isPast ? 1 : 0, borderColor: t.colors.border }}>
            <Text weight="bold" style={{ color: trip.isPast ? t.colors.text : t.colors.onHighlight }}>{button}</Text>
          </View>
        </View>
      </View>
    </PressableScale>
  );
}
