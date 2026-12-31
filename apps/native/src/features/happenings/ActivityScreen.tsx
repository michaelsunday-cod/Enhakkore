import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { WEBSITE_URL } from '@/core/config/env';
import { errorMessage } from '@/core/errors';
import { Button, Card, DetailPanel, FactRow, Icon, Avatar, OfflineBanner, PressableScale, Text, useTheme, StatusShade } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Badge } from '../experiences/ExperiencesScreen';
import { absolute } from '../impact/data';
import { activityEnded, activityKey, inZone, joinState, mapsUrl, placeLabel, priceLabel, useActivity } from './data';
import { GoingRow, Hero, PageTabs, ReportLink, Section } from './parts';
import { ChatPanel, PeoplePanel } from './ListingTabs';
import { currentTab, listingTabs, tabFromParam, useChatAccess, type ListingTab } from './listing';
import { Sessions } from './Sessions';
import { memberPath } from '../members/data';
import { ActivityRecaps } from '../recaps/RecapsSection';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { askFirst } from '@/ui/useConfirm';

/**
 * Activity details, as on the website: picture and title, then the section
 * tabs Overview · Participants · Chat · Recap (Chat only when the server lets
 * the member in). Overview has what, when, where, organiser, what to bring and
 * the dated sessions; Join is at the bottom. Joining registers the member as a
 * participant only (never joins a group); the server enforces capacity and the
 * waiting list.
 */
export function ActivityScreen({ slug, initialTab }: { slug: string; initialTab?: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const query = useActivity(slug);
  const pull = usePullRefresh(query.refetch);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [tab, setTab] = useState<ListingTab>(tabFromParam(initialTab));
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  // Shared with others, so it is the public address (it opens this screen in the app for members).
  const webUrl = `${WEBSITE_URL}/activities/${encodeURIComponent(slug)}`;

  const data = query.data;
  const access = useChatAccess('ACTIVITY', data?.activity.id);
  if (!data) {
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

  const a = data.activity;
  const zone = a.timezone;
  const ended = activityEnded(a);
  const where = [a.meetingPoint, placeLabel(a)].filter(Boolean).join(', ');
  const capacity = typeof a.capacity === 'number' ? a.capacity : null;
  const price = priceLabel(a.price, a.currency, tr('happening.free'));
  const state = joinState(data);
  const host = data.host;
  const gallery = (a.gallery ?? []).map(absolute).filter((g): g is string => !!g);
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: activityKey(slug) });
    // Joining or leaving changes who may open the chat and see the participants.
    await qc.invalidateQueries({ queryKey: ['listing', 'ACTIVITY', a.id] });
  };
  const shown = currentTab(tab, access.data);
  const tabLabel: Record<ListingTab, string> = { overview: tr('listing.tab.overview'), people: tr('listing.tab.participants'), chat: tr('listing.tab.chat'), extra: tr('listing.tab.recap') };

  const join = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.activities.join(slug);
      setNote(r.status === 'APPROVED' ? tr('happening.joined') : r.status === 'WAITLIST' ? r.message ?? tr('happening.onWaitlist') : tr('happening.requestSent'));
      await refresh();
      await qc.invalidateQueries({ queryKey: ['chats'] });
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  // A place, a request and a spot on the waiting list all end the same way, each in its own words.
  const leaving = state === 'requested' ? ['cancelRequestTitle', 'cancelRequest', 'requestCancelled'] : state === 'waitlist' ? ['leaveWaitlistTitle', 'leaveWaitlist', 'waitlistLeft'] : ['leaveTitle', 'leave', 'left'];
  const leave = () =>
    askFirst(tr(`happening.${leaving[0]}`), undefined, [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr(`happening.${leaving[1]}`),
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          void api.activities
            .leave(slug)
            .then(async () => {
              setNote(tr(`happening.${leaving[2]}`));
              await refresh();
            })
            .catch((error) => setNote(errorMessage(error)))
            .finally(() => setBusy(false));
        },
      },
    ]);
  const openChat = async () => {
    setBusy(true);
    try {
      const { id } = await api.chats.openGroup('ACTIVITY', a.id);
      router.push(`/chats/group/${id}`);
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const openGroup = (s: string) => router.push(`/communities/${s}`);

  const status = capacity ? (data.approvedCount >= capacity ? tr('happening.fullWaitlist') : tr('happening.placesLeft', { left: capacity - data.approvedCount, capacity })) : tr('happening.openToAll');

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="activity-page">
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingBottom: 120 }}>
        <Hero image={absolute(a.coverImage)} images={gallery} title={a.title} shareUrl={webUrl} save={{ type: 'ACTIVITY', id: a.id }} />
        <DetailPanel>
          <OfflineBanner />
          <View style={{ gap: t.space[2] }}>
            <Text variant="caption" weight="semibold" tone="muted">{a.category?.name ?? tr('happening.activity')}</Text>
            <Text weight="bold" accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34 }}>{a.title}</Text>
            {a.summary ? <Text tone="muted">{a.summary}</Text> : null}
            {a.status === 'FULL' || a.status === 'CANCELLED' || ended ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                {a.status === 'FULL' ? <Badge label={tr('happening.fullWaitlist')} /> : null}
                {a.status === 'CANCELLED' ? <Badge label={tr('happening.cancelled')} style={{ backgroundColor: t.colors.danger }} /> : null}
                {ended && a.status !== 'CANCELLED' ? <Badge label={tr('happening.tookPlace')} /> : null}
              </View>
            ) : null}
          </View>
          <GoingRow kind="ACTIVITY" subjectId={a.id} count={data.approvedCount} onPress={() => setTab('people')} />

          <PageTabs items={listingTabs(access.data).map((k) => [k, tabLabel[k]] as [ListingTab, string])} selected={shown} onSelect={setTab} label={tr('listing.tab.label')} />

          {shown === 'overview' ? (
            <View style={{ gap: t.space[4] }}>
              <View style={{ gap: t.space[3] }}>
                {a.startsAt ? (
                  <FactRow
                    icon="calendar"
                    title={inZone(a.startsAt, zone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, locale)}
                    sub={`${inZone(a.startsAt, zone, { hour: '2-digit', minute: '2-digit' }, locale)}${a.endsAt ? ` – ${inZone(a.endsAt, zone, { hour: '2-digit', minute: '2-digit' }, locale)}` : ''}`}
                  />
                ) : a.recurrence ? <FactRow icon="calendar-days" title={a.recurrence} /> : null}
                {where ? <FactRow icon="map-pin" title={where} trailing={<Button label={tr('happening.directions')} variant="secondary" size="sm" full={false} onPress={() => void Linking.openURL(mapsUrl(where))} />} /> : null}
                {capacity ? <FactRow icon="users" title={tr('happening.placesLeft', { left: Math.max(0, capacity - data.approvedCount), capacity })} /> : null}
                {price ? <FactRow icon="credit-card" title={price} /> : null}
              </View>

            {data.viewer?.onlineDetails ? (
              <Card>
                <Text weight="bold">{tr('happening.joiningDetails')}</Text>
                <Text selectable>{data.viewer.onlineDetails}</Text>
              </Card>
            ) : null}

            {host && (host.group || host.organiser) ? (
              <Section title={tr('happening.organiser')}>
                <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                  <PersonLine uri={host.organiser?.avatarUrl ? absolute(host.organiser.avatarUrl) : null} name={host.organiser?.username ?? host.organiser?.name ?? a.organiserName ?? 'Enhakkore'} sub={host.organiser?.username && host.organiser.name !== host.organiser.username ? host.organiser.name : undefined} onPress={host.organiser?.username ? () => router.push(memberPath(host.organiser!.username)!) : undefined} />
                  {host.group ? <PersonLine line icon="users" name={host.group.name} sub={tr('explore.type.COMMUNITY')} onPress={() => openGroup(host.group!.slug)} /> : null}
                </View>
              </Section>
            ) : null}

            {a.description ? (
              <Section title={tr('happening.about')}>
                <Text style={{ lineHeight: 22 }}>{a.description}</Text>
              </Section>
            ) : null}
            {a.requirements || a.equipment ? (
              <Section title={tr('happening.bring')}>
                {[a.requirements, a.equipment].filter(Boolean).map((x, i) => <Text key={i}>{x}</Text>)}
              </Section>
            ) : null}
            {a.eligibility || a.rules || a.cancellationTerms ? (
              <Section title={tr('happening.notes')}>
                {[a.eligibility, a.rules, a.cancellationTerms].filter(Boolean).map((x, i) => <Text key={i}>{x}</Text>)}
              </Section>
            ) : null}
            <Sessions slug={slug} locale={locale} />
            </View>
          ) : null}
          {shown === 'people' ? <PeoplePanel kind="ACTIVITY" subjectId={a.id} access={access.data} /> : null}
          {shown === 'chat' && access.data ? <ChatPanel kind="ACTIVITY" subjectId={a.id} access={access.data} /> : null}
          {shown === 'extra' ? <ActivityRecaps activityId={a.id} title={a.title} empty={tr(ended ? 'listing.recap.empty' : 'listing.recap.after')} /> : null}
          <ReportLink targetType="ACTIVITY" targetId={a.id} name={a.title} />
        </DetailPanel>
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.colors.background, borderTopWidth: 1, borderTopColor: t.colors.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[3] }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text weight="bold">{tr('happening.participants', { count: data.approvedCount })}</Text>
            <Text variant="caption" tone="muted" numberOfLines={2} accessibilityLiveRegion="polite">{note ?? status}</Text>
          </View>
          {state === 'organiser' ? (
            <Button label={tr('happening.manage')} full={false} onPress={() => router.push(`/account/hosting/activity/${a.id}` as never)} testID="activity-manage" />
          ) : state === 'closed' ? (
            <Button label={tr('happening.notOpen')} variant="secondary" full={false} disabled />
          ) : state === 'going' ? (
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              {a.chatEnabled ? <Button label={tr('happening.chat')} variant="secondary" full={false} onPress={() => void openChat()} disabled={busy} /> : null}
              <Button label={tr('happening.going')} variant="success" full={false} onPress={leave} loading={busy} accessibilityHint={tr('happening.leaveHint')} />
            </View>
          ) : state === 'requested' || state === 'waitlist' ? (
            <Button label={tr(state === 'requested' ? 'happening.requested' : 'happening.onWaitlistShort')} variant="waiting" full={false} onPress={leave} loading={busy} accessibilityHint={tr(`happening.${leaving[1]}`)} testID="activity-withdraw" />
          ) : (
            <Button label={tr(state === 'waitlistJoin' ? 'happening.joinWaitlist' : state === 'request' ? 'happening.request' : 'happening.join')} full={false} onPress={() => void join()} loading={busy} testID="activity-join" />
          )}
        </View>
      </SafeAreaView>
      <StatusShade />
    </View>
  );
}

/** The organiser, or the community behind it: a picture, the username, the name, and a way in. */
function PersonLine({ uri, icon, name, sub, onPress, line }: { uri?: string | null; icon?: 'users'; name: string; sub?: string; onPress?: () => void; line?: boolean }) {
  const t = useTheme();
  const inside = (
    <>
      {icon ? <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}><Icon name={icon} size={20} /></View> : <Avatar uri={uri} name={name} size={40} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text weight="bold" numberOfLines={1}>{name}</Text>
        {sub ? <Text variant="caption" tone="muted" numberOfLines={1}>{sub}</Text> : null}
      </View>
      {onPress ? <Icon name="chevron-right" size={18} color={t.colors.textFaint} /> : null}
    </>
  );
  const box = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: t.space[3], padding: t.space[3], borderTopWidth: line ? 1 : 0, borderTopColor: t.colors.border };
  return onPress ? <PressableScale onPress={onPress} accessibilityRole="link" accessibilityLabel={[name, sub].filter(Boolean).join('. ')} style={box}>{inside}</PressableScale> : <View style={box}>{inside}</View>;
}
