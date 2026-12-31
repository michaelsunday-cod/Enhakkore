import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { errorMessage } from '@/core/errors';
import { openLink } from '@/core/links';
import { Button, Card, DetailPanel, FactRow, Icon, OfflineBanner, Text, useTheme, StatusShade } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Badge } from '../experiences/ExperiencesScreen';
import { absolute } from '../impact/data';
import { tripWhatsApp, useSite } from '../travel/data';
import { eventEnded, inZone, mapsUrl, placeLabel, priceLabel, useEvent } from './data';
import { EventRegisterSheet } from './EventRegisterSheet';
import { ChatPanel, PeoplePanel, UpdatesPanel } from './ListingTabs';
import { currentTab, eventBarState, listingTabs, tabFromParam, useChatAccess, type EventWithViewer, type ListingTab, type RegisterResult } from './listing';
import { GoingRow, Hero, PageTabs, ReportLink, Section } from './parts';
import { TicketNotes } from './TicketNotes';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/**
 * Event details, as on the website: poster and title, then the section tabs
 * Overview · Attendees · Chat · Updates (Chat only when the server lets the
 * member in). Registration happens in the app (EventRegisterSheet); events
 * whose organiser sells tickets on their own site still open that site. The
 * bottom bar shows the member's own status from the event's `viewer` block.
 */
export function EventScreen({ slug, initialTab }: { slug: string; initialTab?: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const query = useEvent(slug);
  const site = useSite();
  const pull = usePullRefresh(query.refetch);
  const [tab, setTab] = useState<ListingTab>(tabFromParam(initialTab));
  const [sheet, setSheet] = useState(false);
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  // Shared with others, so it is the public address (it opens this screen in the app for members).
  const webUrl = `${WEBSITE_URL}/events/${encodeURIComponent(slug)}`;

  const e = query.data as EventWithViewer | undefined;
  const access = useChatAccess('EVENT', e?.id);
  if (!e) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        {query.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{errorMessage(query.error)}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
            <Button label={tr('common.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const zone = e.timezone;
  const ended = eventEnded(e);
  const bar = eventBarState(e);
  const tickets = e.tickets ?? [];
  const paid = tickets.some((x) => x.price > 0);
  const wa = tripWhatsApp(site.data, e.title, 'event');
  const where = [e.venue, placeLabel(e)].filter(Boolean).join(' · ');
  const mapTarget = [e.venue, e.address, placeLabel(e)].filter(Boolean).join(', ');

  // The organiser's own ticket page is not the Enhakkore website, so it opens outside.
  const external = () => e.externalUrl && void openLink(e.externalUrl, router);
  const registered = async (r: RegisterResult) => {
    // Show the new status at once; the server's answer replaces it.
    qc.setQueryData(['event', slug], (old: EventWithViewer | undefined) =>
      old ? { ...old, viewer: { isOrganiser: false, ...old.viewer, registration: { status: r.status, reference: r.reference, amountDue: r.amountDue, currency: r.currency } } } : old,
    );
    await qc.invalidateQueries({ queryKey: ['event', slug] });
    await qc.invalidateQueries({ queryKey: ['listing', 'EVENT', e.id] });
    if (r.chatId) await qc.invalidateQueries({ queryKey: ['chats'] });
  };
  const shown = currentTab(tab, access.data);
  const tabLabel: Record<ListingTab, string> = { overview: tr('listing.tab.overview'), people: tr('listing.tab.attendees'), chat: tr('listing.tab.chat'), extra: tr('listing.tab.updates') };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="event-page">
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingBottom: 120 }}>
        <Hero image={absolute(e.poster ?? e.coverImage ?? null)} images={e.gallery?.map((u) => absolute(u)).filter((u): u is string => !!u)} title={e.title} shareUrl={webUrl} save={{ type: 'EVENT', id: e.id }} />
        <DetailPanel>
          <OfflineBanner />
          <View style={{ gap: t.space[2] }}>
            <Text variant="caption" weight="semibold" tone="muted">{[e.category?.name ?? tr('happening.event'), e.host === 'ENHAKKORE' ? tr('happening.byEnhakkore') : e.hostName ? tr('happening.hostedBy', { name: e.hostName }) : tr('happening.thirdParty')].join(' · ')}</Text>
            <Text weight="bold" accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34 }}>{e.title}</Text>
            {e.summary ? <Text tone="muted">{e.summary}</Text> : null}
            {e.status === 'SOLD_OUT' || e.status === 'CANCELLED' || ended ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {e.status === 'SOLD_OUT' ? <Badge label={tr('happening.soldOut')} /> : null}
                {e.status === 'CANCELLED' ? <Badge label={tr('happening.cancelled')} style={{ backgroundColor: t.colors.danger }} /> : null}
                {ended ? <Badge label={tr('happening.eventTookPlace')} /> : null}
              </View>
            ) : null}
          </View>
          <GoingRow kind="EVENT" subjectId={e.id} onPress={() => setTab('people')} />

          <TicketNotes tickets={e.viewerTickets} />

          <PageTabs items={listingTabs(access.data).map((k) => [k, tabLabel[k]] as [ListingTab, string])} selected={shown} onSelect={setTab} label={tr('listing.tab.label')} />

          {shown === 'overview' ? (
            <View style={{ gap: t.space[4] }}>
              <View style={{ gap: t.space[3] }}>
                <FactRow
                  icon="calendar"
                  title={inZone(e.startsAt, zone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }, locale)}
                  sub={e.endsAt ? tr('happening.ends', { when: inZone(e.endsAt, zone, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, locale) }) : undefined}
                />
                {where ? (
                  <FactRow
                    icon="map-pin"
                    title={where}
                    sub={e.address ?? undefined}
                    trailing={<Button label={tr('happening.directions')} variant="secondary" size="sm" full={false} onPress={() => void Linking.openURL(mapsUrl(mapTarget))} />}
                  />
                ) : null}
                {e.dressCode ? <FactRow icon="sparkles" title={tr('happening.dressCode', { value: e.dressCode })} /> : null}
                {e.ageRestriction ? <FactRow icon="info" title={tr('happening.age', { value: e.ageRestriction })} /> : null}
                {typeof e.remaining === 'number' ? <FactRow icon="ticket" title={tr('happening.remaining', { count: e.remaining })} /> : null}
              </View>

              {e.description ? (
                <Section title={tr('happening.about')}>
                  <Text style={{ lineHeight: 22 }}>{e.description}</Text>
                </Section>
              ) : null}

              {tickets.length && !ended ? (
                <Section title={tr('happening.tickets')}>
                  {tickets.map((x) => (
                    <View key={x.id} style={{ flexDirection: 'row', gap: t.space[3], padding: t.space[3], borderRadius: 12, borderWidth: 1, borderColor: t.colors.border }}>
                      <View style={{ flex: 1 }}>
                        <Text weight="bold">{x.name}</Text>
                        {x.description ? <Text variant="caption" tone="muted">{x.description}</Text> : null}
                      </View>
                      <Text weight="bold">{priceLabel(x.price, x.currency, tr('happening.free'))}</Text>
                    </View>
                  ))}
                </Section>
              ) : null}
            </View>
          ) : null}
          {shown === 'people' ? <PeoplePanel kind="EVENT" subjectId={e.id} access={access.data} /> : null}
          {shown === 'chat' && access.data ? <ChatPanel kind="EVENT" subjectId={e.id} access={access.data} /> : null}
          {shown === 'extra' ? <UpdatesPanel subjectId={e.id} access={access.data} locale={locale} /> : null}
          <ReportLink targetType="EVENT" targetId={e.id} name={e.title} />
        </DetailPanel>
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.colors.background, borderTopWidth: 1, borderTopColor: t.colors.border }}>
        {bar === 'hosting' ? (
          // The state is a short line above the buttons, so the buttons keep their full width and one line of words.
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: t.space[4], paddingTop: t.space[2] }}>
            <Icon name="badge-check" size={16} color={t.colors.text} />
            <Text variant="caption" weight="semibold" testID="event-bar-state">{tr('listing.bar.hosting')}</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: t.space[2], paddingHorizontal: t.space[4], paddingVertical: t.space[3] }}>
          {bar === 'hosting' ? (
            <View style={{ flex: 1 }}>
              <Button label={tr('happening.manage')} icon="settings" onPress={() => router.push(`/account/hosting/event/${e.id}` as never)} testID="event-manage" />
            </View>
          ) : bar === 'registered' || bar === 'paymentPending' || bar === 'awaiting' ? (
            <View style={{ flex: 1 }}>
              <Button label={tr(`listing.bar.${bar}`)} variant={bar === 'registered' ? 'success' : 'waiting'} onPress={() => setSheet(true)} accessibilityHint={tr('listing.bar.detailsHint')} testID="event-bar-state" />
            </View>
          ) : bar === 'register' || bar === 'external' ? (
            <View style={{ flex: 1 }}>
              <Button label={bar === 'external' ? tr('happening.organiserTickets') : paid ? tr('happening.getTickets') : tr('happening.registerFree')} onPress={() => (bar === 'external' ? external() : setSheet(true))} testID="event-register" />
            </View>
          ) : (
            <View style={{ flex: 1, justifyContent: 'center' }}>
              <Text variant="caption" tone="muted">{bar === 'closed' ? tr('happening.registrationClosed') : bar === 'soldOut' ? tr('happening.soldOut') : tr('happening.noRegistration')}</Text>
            </View>
          )}
          {wa ? (
            <View style={{ flex: 1 }}>
              <Button label={tr('happening.whatsapp')} variant="secondary" onPress={() => void Linking.openURL(wa)} />
            </View>
          ) : null}
        </View>
      </SafeAreaView>
      <EventRegisterSheet visible={sheet} slug={slug} title={e.title} tickets={tickets} existing={e.viewer?.registration ?? null} zone={zone} whatsapp={wa} minAge={e.minAge ?? null} onClose={() => setSheet(false)} onRegistered={(r) => void registered(r)} />
      <StatusShade />
    </View>
  );
}
