import { PLACE_ZONE } from '@/core/placeTime';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { resolveImage } from '@/core/images';
import { openLink } from '@/core/links';
import { BackButton, Button, Card, DetailHero, DetailPanel, FactRow, FootBar, HeroButton, Icon, OfflineBanner, StatusShade, Text, WhatsAppIcon, useTheme, type IconName } from '@/ui';
import { Loader } from '@/ui/Loader';
import { lightTap } from '@/ui/motion';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Badge } from '../experiences/ExperiencesScreen';
import { BlockTitle } from '../experiences/TabTopBar';
import { useSaveItem } from '../experiences/useSaveItem';
import { extraDescription, leadPrice, money, stageLabel, tripDates, tripLength, tripWhatsApp, upcomingDepartures, useSite, useTrip } from './data';
import { serviceIcon } from './services';

/**
 * One trip, as on the website's trip page: photos, a date to choose, what it is, what
 * is included and not, the plan day by day, the facts and the terms, on one page.
 * "Join Trip" opens the in-app application form on the chosen date; paying and sending
 * the receipt follow on the booking page.
 */
export function TripScreen({ slug }: { slug: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [picked, setPicked] = useState<string | null>(null);
  const query = useTrip(slug);
  const site = useSite();
  const saveOf = useSaveItem('TRIP');
  const pull = usePullRefresh(query.refetch);
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const webUrl = `${WEBSITE_URL}/travel/${encodeURIComponent(slug)}`;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/travel'));

  const trip = query.data;
  if (!trip) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <View style={{ padding: t.space[4] }}><BackButton onPress={goBack} /></View>
        {query.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{tr('travel.tripError')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const upcoming = upcomingDepartures(trip.departures);
  // The date asked for while it can still be joined, else the first that can, else the next one.
  const chosen = upcoming.find((d) => d.id === picked && d.bookable) ?? upcoming.find((d) => d.bookable) ?? upcoming[0];
  const photos = [trip.heroImage, ...trip.galleryItems.map((g) => g.src)].map(resolveImage).filter((src, i, all): src is string => !!src && all.indexOf(src) === i);
  const wa = tripWhatsApp(site.data, trip.title);
  // A trip that has taken place shows "Past trip" only: a stage staff set before it ran ("Registration open") would contradict it.
  const stage = trip.isPast ? null : stageLabel(trip.stage);
  const length = tripLength(tr, trip.durationDays, trip.durationNights);
  const share = () => void Share.share({ message: `${trip.title}\n${webUrl}`, url: webUrl, title: trip.title });
  const join = () => router.push(`/travel/${encodeURIComponent(slug)}/apply${chosen?.bookable ? `?departure=${encodeURIComponent(chosen.id)}` : ''}` as never);
  const extra = extraDescription(trip.summary, trip.description);
  const requirements = trip.requirements ?? [];
  const save = saveOf(trip.id);
  const facts = ([
    ['map-pin', tr('travel.fact.departsFrom'), trip.departureCity],
    ['flag', tr('travel.fact.meetingPoint'), trip.meetingPoint],
    ['users', tr('travel.fact.group'), chosen?.capacity ? tr('travel.places', { count: chosen.capacity }) : null],
    ['user', tr('travel.fact.minimum'), trip.minParticipants ? tr('travel.travellers', { count: trip.minParticipants }) : null],
    ['users', tr('travel.fact.maximum'), trip.maxParticipants ? tr('travel.travellers', { count: trip.maxParticipants }) : null],
    ['bed-double', tr('travel.fact.accommodation'), trip.accommodation],
    ['map', tr('travel.fact.transport'), trip.transport],
  ] as [IconName, string, string | null][]).filter((f): f is [IconName, string, string] => !!f[2]);

  const block = (title: string, children: ReactNode, testID?: string) => (
    <View testID={testID} style={{ gap: t.space[3], marginTop: t.space[2] }}>
      <BlockTitle>{title}</BlockTitle>
      {children}
    </View>
  );
  const lines = (items: string[], icon: (line: string) => IconName, muted = false) => (
    <View style={{ gap: t.space[3] }}>
      {items.map((line) => (
        <View key={line} style={{ flexDirection: 'row', gap: t.space[3] }}>
          <View aria-hidden style={{ paddingTop: 2 }}><Icon name={icon(line)} size={20} color={muted ? t.colors.textMuted : t.colors.text} /></View>
          <Text tone={muted ? 'muted' : 'default'} style={{ flex: 1 }}>{line}</Text>
        </View>
      ))}
    </View>
  );
  const soft = (children: ReactNode) => <View style={{ borderRadius: 14, padding: t.space[4], gap: t.space[2], backgroundColor: t.colors.surfaceRaised }}>{children}</View>;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="trip-page">
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingBottom: 120 }}>
        <DetailHero
          images={photos}
          label={trip.title}
          left={<HeroButton icon="chevron-left" label={tr('common.back')} onPress={goBack} testID="back-button" />}
          right={
            <>
              <HeroButton icon="share-2" label={tr('xp.share')} onPress={share} testID="trip-share" />
              {save ? <HeroButton icon="heart" label={save.on ? tr('explore.unsave', { title: trip.title }) : tr('explore.save', { title: trip.title })} onPress={save.toggle} on={save.on} testID="trip-save" /> : null}
            </>
          }
        />
        <DetailPanel>
          <OfflineBanner />
          <View style={{ gap: 4 }}>
            {trip.destinationLabel ? <Text variant="caption" tone="muted">{trip.destinationLabel}</Text> : null}
            <Text variant="title" accessibilityRole="header">{trip.title}</Text>
            {trip.subtitle ? <Text tone="muted">{trip.subtitle}</Text> : null}
            <Text tone="muted">{length}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], marginTop: t.space[2] }}>
              <Badge label={trip.isPast ? tr('travel.pastTrip') : tr('travel.groupTrip')} />
              {stage ? <Badge label={stage} gold /> : null}
            </View>
          </View>
          {trip.isPast ? <Text tone="muted">{tr('travel.pastBody')}</Text> : null}

          {upcoming.length ? block(
            tr('travel.chooseDate'),
            <View accessibilityRole="radiogroup" accessibilityLabel={tr('travel.chooseDate')} style={{ borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
              {upcoming.map((d, i) => {
                const on = d.bookable && d.id === chosen?.id;
                const ink = on ? t.picked.ink : t.colors.text;
                const quiet = on ? t.picked.ink : t.colors.textMuted;
                return (
                  <Pressable
                    key={d.id}
                    onPress={() => {
                      if (!on) lightTap();
                      setPicked(d.id);
                    }}
                    disabled={!d.bookable}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: !d.bookable }}
                    testID={`trip-date-${i}`}
                    style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[3], borderTopWidth: i ? 1 : 0, borderTopColor: t.colors.border, backgroundColor: on ? t.picked.fill : t.colors.surface }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text weight="bold" style={{ color: ink }}>{tripDates(d.startDate, d.endDate, locale)}</Text>
                      <Text variant="caption" style={{ color: quiet }}>{tr('travel.seatsOf', { left: d.seatsLeft, total: d.capacity })}</Text>
                      <Text variant="caption" weight="semibold" style={{ color: quiet }}>{`${money(d.price, trip.currency)} ${tr('travel.perPerson')}`}</Text>
                      {d.bookingDeadline ? <Text variant="caption" style={{ color: quiet }}>{tr('travel.applyBy', { date: new Date(d.bookingDeadline).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: PLACE_ZONE }) })}</Text> : null}
                    </View>
                    {on ? <Icon name="check" size={22} color={t.picked.ink} /> : !d.bookable ? <Text variant="caption" weight="bold" tone="muted">{d.seatsLeft === 0 ? tr('travel.full') : tr('travel.closed')}</Text> : null}
                  </Pressable>
                );
              })}
            </View>,
            'trip-dates',
          ) : null}

          <View style={{ gap: t.space[3], marginTop: t.space[2] }}>
            <Text>{trip.summary}</Text>
            {extra ? <Text>{extra}</Text> : null}
            {trip.videoUrl ? <Button label={tr('travel.watchVideo')} icon="play" variant="secondary" onPress={() => void openLink(trip.videoUrl!, router)} /> : null}
          </View>

          {trip.includes.length ? block(tr('travel.included'), lines(trip.includes, serviceIcon), 'trip-included') : null}
          {block(
            tr('travel.notIncluded'),
            trip.excludes.length ? lines(trip.excludes, () => 'x', true) : <Text tone="muted">{tr('travel.notIncludedEmpty')}</Text>,
            'trip-not-included',
          )}
          {trip.toConfirm.length ? soft(<><Text weight="bold">{tr('travel.stillConfirming')}</Text>{lines(trip.toConfirm, () => 'clock')}</>) : null}

          {block(
            tr('travel.dayByDay'),
            trip.itinerary.length ? trip.itinerary.map((day, i) => (
              <View key={day.dayNumber} style={{ flexDirection: 'row', gap: t.space[3] }}>
                <View aria-hidden style={{ alignItems: 'center' }}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}><Text variant="caption" weight="bold" maxFontSizeMultiplier={1.2}>{String(day.dayNumber)}</Text></View>
                  {i < trip.itinerary.length - 1 ? <View style={{ flex: 1, width: 1, marginTop: 6, backgroundColor: t.colors.borderStrong }} /> : null}
                </View>
                <View style={{ flex: 1, gap: 6, paddingBottom: t.space[3] }}>
                  <Text variant="caption" tone="muted">{`${tr('travel.day', { n: day.dayNumber })}${day.label ? ` · ${day.label}` : ''}`}</Text>
                  <Text weight="bold">{day.title}</Text>
                  {day.summary ? <Text tone="muted">{day.summary}</Text> : null}
                  {day.stops.map((stop) => (
                    <View key={stop.name} style={{ gap: 2 }}>
                      <Text weight="semibold">
                        {stop.name}
                        {stop.provisional ? <Text variant="caption" tone="muted">{`  ${tr('travel.toBeConfirmed')}`}</Text> : null}
                      </Text>
                      {stop.detail ? <Text variant="caption" tone="muted">{stop.detail}</Text> : null}
                    </View>
                  ))}
                  {day.accommodation ? <Text variant="caption" tone="muted">{tr('travel.overnight', { place: day.accommodation })}</Text> : null}
                </View>
              </View>
            )) : <Text tone="muted">{tr('travel.noItinerary')}</Text>,
            'trip-days',
          )}

          {facts.length ? block(tr('xp.goodToKnow'), facts.map(([icon, label, value]) => <FactRow key={label} icon={icon} title={value} sub={label} />)) : null}
          {requirements.length ? block(tr('travel.whatToBring'), lines(requirements, () => 'check')) : null}

          {!trip.isPast ? block(
            tr('travel.apply.price'),
            <>
              {trip.priceTiers.filter((tier) => tier.currency !== trip.currency).map((tier) => (
                <Text key={tier.label}>{`${tier.label}: ${money(tier.amount, tier.currency)}`}</Text>
              ))}
              <Text variant="caption" tone="muted">{tr('travel.priceNote')}</Text>
              {trip.depositAmount ? soft(
                <>
                  <Text weight="semibold">{tr('travel.deposit', { amount: money(trip.depositAmount, trip.currency) })}</Text>
                  <Text tone="muted">{tr('travel.balance', { amount: money(Math.max(0, (chosen?.price ?? trip.basePrice) - trip.depositAmount), trip.currency) })}</Text>
                </>,
              ) : null}
              {trip.paymentInstructions ? <Text tone="muted">{trip.paymentInstructions}</Text> : null}
              <Text variant="caption" tone="muted">{tr('travel.paymentNote')}</Text>
            </>,
            'trip-price',
          ) : null}
          {trip.cancellationPolicy ? block(tr('travel.cancellation'), <Text>{trip.cancellationPolicy}</Text>) : null}

          {soft(
            <>
              <FactRow icon="lock" title={tr('travel.groupTitle')} sub={tr('travel.groupBody')} />
              <Button label={tr('travel.myTripGroups')} variant="secondary" onPress={() => router.push('/chats?tab=activities')} />
            </>,
          )}
        </DetailPanel>
      </ScrollView>

      {!trip.isPast || wa ? (
        <FootBar title={trip.isPast ? undefined : leadPrice(trip, chosen)} note={trip.isPast ? undefined : tr('travel.perPerson')} testID="trip-foot">
          {wa ? (
            <Pressable onPress={() => void openLink(wa, router)} accessibilityRole="link" accessibilityLabel={trip.isPast ? tr('travel.askWhatsApp') : tr('travel.whatsapp')} testID="trip-whatsapp" style={{ height: 48, width: trip.isPast ? undefined : 48, flex: trip.isPast ? 1 : undefined, borderRadius: t.radius.button, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.colors.borderControl, backgroundColor: t.panel }}>
              <WhatsAppIcon size={20} color={t.colors.text} />
              {trip.isPast ? <Text weight="bold">{tr('travel.askWhatsApp')}</Text> : null}
            </Pressable>
          ) : null}
          {!trip.isPast ? <Button label={tr(chosen?.bookable ? 'travel.joinTrip' : upcoming.length && upcoming.every((d) => d.seatsLeft === 0) ? 'travel.full' : 'travel.closed')} disabled={!chosen?.bookable} onPress={join} grow testID="trip-join" /> : null}
        </FootBar>
      ) : null}
      <StatusShade />
    </View>
  );
}
