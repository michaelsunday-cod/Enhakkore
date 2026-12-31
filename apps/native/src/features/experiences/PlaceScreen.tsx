import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Image } from 'expo-image';
import { Linking, Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { openLink } from '@/core/links';
import { BackButton, Button, Card, DetailHero, DetailPanel, FactRow, HeroButton, Icon, OfflineBanner, QuickTiles, StatusShade, Text, WhatsAppIcon, useTheme, type IconName } from '@/ui';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { mapsUrl } from '../happenings/data';
import { ReportLink } from '../happenings/parts';
import { hoursOf, mediaOf, offersOf, socialsOf, usePlace, whereOf, youTubeThumb } from './data';
import { Badge } from './ExperiencesScreen';
import { ReviewSheet } from './ReviewSheet';
import { BlockTitle } from './TabTopBar';
import { useSaveItem } from './useSaveItem';

/**
 * One place: its photos, what it is, the facts, four quick buttons, then one page to
 * read down — what it offers, videos, our visit, reviews and how to reach it. Only what
 * the place's own record says is shown. Writing a review and reporting a place happen in
 * the app (ReviewSheet and the report sheet), with the website's endpoints.
 */

/** The parts of the page a link can open on (?tab=…), from when they were tabs. */
type Part = 'media' | 'visit' | 'contact';

const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');

export function PlaceScreen({ slug, initialTab }: { slug: string; initialTab?: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [reviewing, setReviewing] = useState(false);
  const query = usePlace(slug);
  const saveOf = useSaveItem('PLACE');
  const pull = usePullRefresh(query.refetch);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [panelY, setPanelY] = useState<number | null>(null);
  const [partY, setPartY] = useState<number | null>(null);
  const webUrl = `${WEBSITE_URL}/experiences/places/${encodeURIComponent(slug)}`;
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/experiences'));

  // Opened on a part (a video in the list): go there once, when it has been laid out.
  const gone = useRef(false);
  useEffect(() => {
    if (gone.current || panelY === null || partY === null) return;
    gone.current = true;
    scroller.current?.scrollTo({ y: Math.max(0, panelY + partY - 80), animated: false });
  }, [panelY, partY]);
  const part = (key: Part, children: ReactNode) => (
    <View testID={`place-${key}`} onLayout={initialTab === key ? (e) => setPartY(e.nativeEvent.layout.y) : undefined} style={{ gap: t.space[3], marginTop: t.space[2] }}>{children}</View>
  );

  if (!query.data) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <View style={{ padding: t.space[4] }}><BackButton onPress={goBack} /></View>
        {query.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{tr('xp.placeError')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const data = query.data;
  const place = data.place;
  const name = place.name;
  const { photos, videos } = mediaOf(data);
  const offers = offersOf(place);
  const hours = hoursOf(place);
  const socials = socialsOf(place);
  const where = whereOf(place);
  const category = place.category && typeof place.category === 'object' ? str((place.category as { name?: unknown }).name) : '';
  const details = (place.details && typeof place.details === 'object' ? place.details : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string' && v).join(', ') : '');
  const facts = [
    [tr('xp.fact.cuisine'), list(details.cuisines)],
    [tr('xp.fact.meals'), list(details.meals)],
    [tr('xp.fact.music'), str(details.music)],
    [tr('xp.fact.age'), str(details.ageLimit)],
    [tr('xp.fact.dress'), str(details.dressCode)],
    [tr('xp.fact.events'), list(details.eventTypes)],
    [tr('xp.fact.bestTime'), str(details.bestTime)],
  ].filter(([, v]) => v);
  const price = str(place.priceRange);
  const entry = str(details.entryFee);
  const visitedAt = str(place.visitedAt);
  const day = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const share = () => void Share.share({ message: `${name} — ${webUrl}`, url: webUrl, title: name });
  const external = (url: string) => void openLink(url, router);
  const save = saveOf(place.id);

  const phone = str(place.phone);
  const whatsapp = str(place.whatsapp);
  const email = str(place.email);
  const website = /^https?:\/\//i.test(str(place.website)) ? str(place.website) : '';
  const address = str(place.address);
  const { latitude, longitude } = place as { latitude?: unknown; longitude?: unknown };
  const onMap = typeof latitude === 'number' && typeof longitude === 'number' ? `${latitude},${longitude}` : address ? [name, address].join(', ') : '';
  const hasContact = !!(phone || whatsapp || email || website || socials.length || address);
  const call = () => external(`tel:${phone.replace(/\s/g, '')}`);
  const tiles = [
    ...(onMap ? [{ key: 'map', icon: 'map-pin' as const, label: tr('xp.map'), onPress: () => void Linking.openURL(mapsUrl(onMap)), testID: 'place-map' }] : []),
    ...(phone ? [{ key: 'call', icon: 'phone' as const, label: tr('xp.call'), onPress: call, testID: 'place-call' }] : []),
    ...(website ? [{ key: 'website', icon: 'globe' as const, label: tr('xp.website'), onPress: () => external(website), testID: 'place-website' }] : []),
    ...(save ? [{ key: 'save', icon: 'heart' as const, label: save.on ? tr('xp.saved') : tr('common.save'), onPress: save.toggle, on: save.on, testID: 'place-save' }] : []),
  ];

  const row = (icon: IconName | 'whatsapp', label: string, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="link" style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: pressed ? 0.6 : 1 })}>
      {icon === 'whatsapp' ? <WhatsAppIcon size={22} color={t.colors.text} /> : <Icon name={icon} size={22} />}
      <Text weight="semibold" style={{ flex: 1 }} numberOfLines={2}>{label}</Text>
      <Icon name="chevron-right" size={18} color={t.colors.textMuted} />
    </Pressable>
  );
  const pairs = (rows: [string, string][]) => (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
      {rows.map(([label, value], i) => (
        <View key={`${label}${i}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[3], borderTopWidth: i ? 1 : 0, borderTopColor: t.colors.border }}>
          <Text tone="muted">{label}</Text>
          <Text weight="semibold" style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Text>
        </View>
      ))}
    </View>
  );
  const block = (title: string, children: ReactNode, testID?: string) => (
    <View testID={testID} style={{ gap: t.space[3], marginTop: t.space[2] }}>
      <BlockTitle>{title}</BlockTitle>
      {children}
    </View>
  );
  const offer = (key: string, title: string, body: string) => (
    <View key={key} style={{ borderRadius: 14, padding: t.space[4], gap: 4, backgroundColor: t.colors.surfaceRaised }}>
      <Text weight="bold">{title}</Text>
      {body ? <Text>{body}</Text> : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="place-profile">
      <ScrollView ref={scroller} refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}>
        <DetailHero
          images={photos}
          label={name}
          left={<HeroButton icon="chevron-left" label={tr('common.back')} onPress={goBack} testID="back-button" />}
          right={<HeroButton icon="share-2" label={tr('xp.share')} onPress={share} testID="place-share" />}
        />
        <View onLayout={(e) => setPanelY(e.nativeEvent.layout.y)}>
          <DetailPanel style={{ paddingBottom: t.space[10] }}>
            <OfflineBanner />
            <View style={{ gap: 4 }}>
              {category || where ? <Text variant="caption" tone="muted">{[category, where].filter(Boolean).join(' · ')}</Text> : null}
              <Text variant="title" accessibilityRole="header">{name}</Text>
              {str(place.summary) ? <Text>{str(place.summary)}</Text> : null}
              {visitedAt || place.sponsored || place.infoSource === 'VERIFIED' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2], marginTop: t.space[2] }}>
                  {visitedAt ? <Badge label={tr('xp.visitedBy')} icon="check" /> : null}
                  {place.sponsored ? <Badge label={tr('xp.paid')} gold /> : null}
                  {place.infoSource === 'VERIFIED' ? <Badge label={tr('xp.verified')} verified icon="badge-check" /> : null}
                </View>
              ) : null}
              {place.sponsored ? <Text variant="caption" tone="muted">{tr('xp.sponsoredNote')}</Text> : null}
              {data.photoSource === 'GOOGLE' ? <Text variant="caption" tone="muted">{`${tr('xp.photosGoogle')}${data.photoCredits?.length ? ` · ${data.photoCredits.slice(0, 4).map((c) => c.name).join(', ')}` : ''}`}</Text> : null}
              {photos.length && str(place.imageCredit) ? <Text variant="caption" tone="muted">{str(place.imageCredit)}</Text> : null}
            </View>

            {hours.length === 1 || price || entry || data.rating ? (
              <View style={{ gap: t.space[2] }}>
                {hours.length === 1 ? <FactRow icon="clock" title={`${hours[0]!.days}, ${hours[0]!.hours}`} sub={tr('xp.hours')} /> : null}
                {entry ? <FactRow icon="ticket" title={entry} sub={tr('xp.fact.entry')} /> : null}
                {price ? <FactRow icon="wallet" title={price} sub={tr('xp.fact.price')} /> : null}
                {data.rating ? <FactRow icon="star" title={String(data.rating.average)} sub={tr('xp.reviews', { count: data.rating.count })} /> : null}
              </View>
            ) : null}

            {tiles.length ? <QuickTiles items={tiles} testID="place-tiles" /> : null}

            {str(place.description) ? <Text>{str(place.description)}</Text> : null}
            {place.infoSource !== 'VERIFIED' ? (
              <View style={{ borderRadius: 14, padding: t.space[4], backgroundColor: t.colors.surfaceRaised }}>
                <Text variant="label" tone="muted">{place.infoSource === 'BUSINESS_SUBMITTED' ? tr('xp.byBusiness') : tr('xp.unverified')}</Text>
              </View>
            ) : null}
            {str(place.offers) ? offer('current', tr('xp.currentOffer'), str(place.offers)) : null}
            {data.deals.map((deal) => offer(deal.id, str(deal.title), str(deal.description)))}

            {offers.length ? block(
              tr('xp.offers'),
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[3] }}>
                {offers.map((o) => (
                  <View key={o} style={{ width: '50%', flexDirection: 'row', gap: t.space[2], paddingRight: t.space[2] }}>
                    <View aria-hidden style={{ paddingTop: 3 }}><Icon name="check" size={18} /></View>
                    <Text style={{ flex: 1 }}>{o}</Text>
                  </View>
                ))}
              </View>,
            ) : null}
            {hours.length > 1 ? block(tr('xp.hours'), pairs(hours.map((h) => [h.days, h.hours]))) : null}
            {str(place.menu) || str(place.menuUrl) ? block(
              tr('xp.menu'),
              <>
                {str(place.menu) ? <Text>{str(place.menu)}</Text> : null}
                {/^https?:\/\//i.test(str(place.menuUrl)) ? <Button label={tr('xp.openMenu')} variant="secondary" onPress={() => external(str(place.menuUrl))} /> : null}
              </>,
            ) : null}
            {facts.length ? block(tr('xp.goodToKnow'), pairs(facts as [string, string][])) : null}

            {videos.length ? part(
              'media',
              <>
                <BlockTitle>{tr('xp.videos')}</BlockTitle>
                {videos.map((v) => <VideoRow key={v.url} url={v.url} title={v.title ?? null} poster={v.poster ?? null} />)}
              </>,
            ) : null}

            {part(
              'visit',
              visitedAt ? (
                <>
                  <BlockTitle>{tr('xp.tab.visit')}</BlockTitle>
                  <Text variant="caption" tone="muted">{tr('xp.visitedOn', { date: day(visitedAt) })}</Text>
                  <Text tone={str(place.visitNotes) ? 'default' : 'muted'}>{str(place.visitNotes) || tr('xp.noWriteUp')}</Text>
                </>
              ) : (
                <FactRow icon="info" title={tr('xp.notVisitedTitle')} sub={tr('xp.notVisitedBody')} />
              ),
            )}

            {block(
              tr('xp.memberReviews'),
              <>
                {data.reviews.length === 0 ? <Text tone="muted">{tr('xp.noReviews')}</Text> : null}
                {data.reviews.map((r) => (
                  <View key={r.id} style={{ borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, padding: t.space[4], gap: t.space[2] }}>
                    <View accessible accessibilityLabel={tr('xp.stars', { count: r.rating })} style={{ flexDirection: 'row', gap: 2 }}>
                      {[1, 2, 3, 4, 5].map((n) => <Icon key={n} name="star" size={16} filled={n <= r.rating} color={n <= r.rating ? t.colors.text : t.colors.borderStrong} />)}
                    </View>
                    <Text>{r.body}</Text>
                    <Text variant="caption" tone="muted">{`${r.author.name}${r.author.country ? `, ${r.author.country}` : ''} · ${new Date(r.createdAt).toLocaleDateString(locale, { month: 'short', year: 'numeric' })}`}</Text>
                  </View>
                ))}
                <Button label={tr('xp.writeReview')} icon="star" variant="secondary" onPress={() => setReviewing(true)} testID="place-write-review" />
              </>,
              'place-reviews',
            )}

            {part(
              'contact',
              <>
                <BlockTitle>{tr('xp.tab.contact')}</BlockTitle>
                <View>
                  {phone ? row('phone', phone, call) : null}
                  {whatsapp ? row('whatsapp', `WhatsApp ${whatsapp}`, () => external(`https://wa.me/${whatsapp.replace(/\D/g, '')}`)) : null}
                  {email ? row('mail', email, () => external(`mailto:${email}`)) : null}
                  {socials.map((s) => row('external-link', s.label, () => external(s.url)))}
                </View>
                {address ? <FactRow icon="map-pin" title={address} /> : null}
                {!hasContact ? <Text tone="muted">{tr('xp.noContact')}</Text> : null}
                <ReportLink targetType="PLACE" targetId={place.id} name={name} />
              </>,
            )}
          </DetailPanel>
        </View>
      </ScrollView>
      <ReviewSheet visible={reviewing} slug={slug} name={name} onClose={() => setReviewing(false)} />
      <StatusShade />
    </View>
  );
}

/** A video opens where it lives (YouTube, the place's own page…), outside the app. */
function VideoRow({ url, title, poster }: { url: string; title: string | null; poster: string | null }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const image = poster || youTubeThumb(url);
  return (
    <Pressable onPress={() => void openLink(url, router)} accessibilityRole="link" accessibilityLabel={title ?? tr('xp.playVideo')} style={{ gap: 6 }}>
      <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden', backgroundColor: t.colors.header, alignItems: 'center', justifyContent: 'center' }}>
        {image ? <Image source={{ uri: image }} style={{ position: 'absolute', width: '100%', height: '100%' }} contentFit="cover" /> : null}
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.scrim, borderWidth: 2, borderColor: t.colors.onImage, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="play" size={22} color={t.colors.onImage} />
        </View>
      </View>
      {title ? <Text weight="semibold">{title}</Text> : null}
      <Text variant="caption" tone="muted">{tr('xp.opensOutside')}</Text>
    </Pressable>
  );
}
