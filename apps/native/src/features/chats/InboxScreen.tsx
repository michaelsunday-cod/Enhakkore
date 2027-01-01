import { PLACE_ZONE } from '@/core/placeTime';
import { useDockSpace } from '@/ui/dock';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, BackHandler, FlatList, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { plainName } from '@/core/names';
import { ActionSheet, Button, EmptyState, Icon, IconButton, OfflineBanner, Text, useTheme, type IconName } from '@/ui';
import { selection } from '@/ui/haptics';
import { LandingMark } from '@/ui/Logo';
import { PushPrompt } from '../account/PushPrompt';
import { Avatar } from './Avatar';
import { photoCaption } from './engine';
import { inboxTime } from './format';
import { type InboxRow, type PreviewKind, isCommunityChat, useInbox } from './inbox';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { useSession } from '@/core/session/SessionProvider';
import { prefetchThread } from './useThread';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

const FILTERS = ['personal', 'groups', 'activities'] as const;
type Filter = (typeof FILTERS)[number];
/** What a link may open: a filter, or the message requests. */
export const INBOX_TABS = [...FILTERS, 'requests'] as const;
type Tab = (typeof INBOX_TABS)[number];

/** How many of the newest chats in each list are loaded ahead of a tap. */
const PREFETCH_TOP = 6;

/**
 * The chats in three lists, newest first and updated live: People, Communities (community
 * and group chats) and Trips & events (one chat per activity, event or trip). It opens on
 * People, and searching looks through all three at once. Message requests are one line above
 * the people, only while there are any.
 */
export function InboxScreen({ open: asked, onOpened }: { open?: Tab; onOpened?: () => void } = {}) {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const inbox = useInbox();
  const pull = usePullRefresh(inbox.refresh);
  const [tab, setFilter] = useState<Filter>(asked && asked !== 'requests' ? asked : 'personal');
  const [asking, setAsking] = useState(asked === 'requests');
  // A link can ask for one tab. It is used once, so the same link works again later.
  useEffect(() => {
    if (!asked) return;
    setAsking(asked === 'requests');
    if (asked !== 'requests') setFilter(asked);
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const needle = search.trim().toLowerCase();
  const shown = needle ? 'all' : tab;
  const rows = useMemo(() => {
    const list = inbox[shown];
    return needle ? list.filter((r) => r.title.toLowerCase().includes(needle)) : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, inbox.all, inbox.personal, inbox.groups, inbox.activities, needle]);

  const open = async (row: InboxRow) => {
    if (row.kind === 'direct' && row.id) return router.push(`/chats/direct/${row.id}`);
    if (row.kind === 'trip' && row.id) return router.push(`/chats/trip/${row.id}`);
    try {
      setBusy(row.key);
      // A group chat nobody has opened yet is created on first open, as on the website.
      const id = row.id ?? (await api.chats.openGroup(row.subjectType!, row.subjectId!)).id;
      router.push(`/chats/group/${id}`);
    } catch (error) {
      Alert.alert(tr('chats.title'), errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const answer = async (row: InboxRow, accept: boolean) => {
    if (!row.id) return;
    try {
      setBusy(row.key);
      await api.chats.respond(row.id, accept);
      await qc.invalidateQueries({ queryKey: ['chats'] });
      if (accept) router.push(`/chats/direct/${row.id}`);
    } catch (error) {
      Alert.alert(tr('chats.requests'), errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  // Load the top chats in the background so they open instantly.
  const { user } = useSession();
  const meId = user?.id ?? null;
  const prefetched = useRef(new Set<string>());
  useEffect(() => {
    if (!meId) return;
    const top = [...inbox.personal.slice(0, PREFETCH_TOP), ...inbox.groups.slice(0, PREFETCH_TOP), ...inbox.activities.slice(0, PREFETCH_TOP)].filter((r) => r.id && !prefetched.current.has(r.key));
    if (!top.length) return;
    const timer = setTimeout(() => {
      void (async () => {
        // One after another, so the server is never flooded.
        for (const row of top) {
          prefetched.current.add(row.key);
          await prefetchThread(qc, row.kind, row.id!, meId).catch(() => undefined);
        }
      })();
    }, 800);
    return () => clearTimeout(timer);
  }, [inbox.personal, inbox.groups, inbox.activities, meId, qc]);

  // On the requests, the phone's back button returns to the chats.
  useFocusEffect(
    useCallback(() => {
      if (!asking) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setAsking(false);
        return true;
      });
      return () => sub.remove();
    }, [asking]),
  );

  const problem = inbox.failedFor(shown);
  const friends = { label: tr('chats.findFriends'), onPress: () => router.push('/account/friends') };
  const explore = { label: tr('chats.findJoin'), onPress: () => router.navigate('/') };
  const empty = {
    personal: { icon: 'message-circle', body: tr('chats.findFriendsBody'), action: friends },
    groups: { icon: 'users', body: tr('chats.empty.groups.body'), action: explore },
    activities: { icon: 'calendar-days', body: tr('chats.empty.activities.body'), action: explore },
  } as const;

  if (asking) {
    const trouble = inbox.failedFor('requests');
    return (
      <SafeAreaView edges={['top']} testID="chats-requests" style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], paddingHorizontal: t.space[2], paddingVertical: t.space[1] }}>
          <IconButton icon="chevron-left" size="lg" label={tr('common.back')} onPress={() => setAsking(false)} testID="chats-requests-back" />
          <Text variant="heading" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{tr('chats.requestsTitle')}</Text>
        </View>
        <FlatList
          data={inbox.requests}
          keyExtractor={(r) => r.key}
          contentContainerStyle={{ paddingHorizontal: t.space[4], flexGrow: 1, paddingBottom: t.space[4] + dock }}
          refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
          ListHeaderComponent={inbox.requests.length ? <Text tone="muted" style={{ paddingBottom: t.space[2] }}>{tr('chats.requestsNote')}</Text> : undefined}
          ListEmptyComponent={
            trouble ? (
              <EmptyState icon="wifi-off" title={errorMessage(trouble)} action={{ label: tr('common.retry'), variant: 'secondary', onPress: () => void inbox.refresh() }} alert testID="chats-error" />
            ) : inbox.waitingFor('requests') ? (
              <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
            ) : (
              <EmptyState icon="mail" title={tr('chats.empty.requests.title')} body={tr('chats.empty.requests.body')} testID="chats-empty" />
            )
          }
          renderItem={({ item }) => <Row row={item} locale={i18n.language} busy={busy === item.key} onPress={() => void open(item)} request={{ accept: () => void answer(item, true), decline: () => void answer(item, false) }} />}
        />
      </SafeAreaView>
    );
  }

  const missing = rows.length > 0 && !!problem;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      <View testID="chats-top-bar" style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space[4], paddingTop: t.space[2] }}>
        <View accessible accessibilityRole="header" accessibilityLabel={tr('chats.title')} style={{ width: 44 }}>
          <LandingMark size={34} />
        </View>
        <View style={{ flex: 1, minWidth: 0, height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 14, marginRight: 6, backgroundColor: t.colors.surfaceRaised }}>
          <Ionicons name="search" size={19} color={t.colors.text} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={tr('chats.search')}
            placeholderTextColor={t.colors.textMuted}
            accessibilityLabel={tr('chats.search')}
            returnKeyType="search"
            autoCorrect={false}
            maxFontSizeMultiplier={1.2}
            testID="chats-search"
            style={{ flex: 1, minWidth: 0, height: 42, paddingVertical: 0, paddingRight: search ? 0 : 12, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 }}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} accessibilityRole="button" accessibilityLabel={tr('common.clear')} hitSlop={4} testID="chats-search-clear" style={{ width: 38, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="x" size={18} color={t.colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable onPress={() => setStarting(true)} accessibilityRole="button" accessibilityLabel={tr('chats.new')} testID="chats-new" hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 27, height: 27, borderRadius: 8, borderWidth: 1.8, borderColor: t.colors.text, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="add" size={20} color={t.colors.text} />
          </View>
        </Pressable>
        <Pressable onPress={() => router.push('/me')} accessibilityRole="button" accessibilityLabel={tr('tabs.me')} testID="account-button" hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Ionicons name="person-circle-outline" size={28} color={t.colors.text} />
        </Pressable>
      </View>
      <Filters
        label={tr('chats.title')}
        selected={needle ? null : tab}
        onSelect={(key) => {
          setSearch('');
          setFilter(key);
        }}
        items={[
          { key: 'personal', text: tr('chats.people'), count: unreadOf(inbox.personal) },
          { key: 'groups', text: tr('chats.communities'), count: unreadOf(inbox.groups) },
          { key: 'activities', text: tr('chats.tripsEvents'), count: unreadOf(inbox.activities) },
        ]}
      />
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: t.space[4], flexGrow: 1, paddingBottom: t.space[4] + dock }}
          refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
          ListHeaderComponent={
            <View style={{ paddingVertical: t.space[1] }}>
              <PushPrompt />
              {inbox.requests.length && !needle && tab === 'personal' ? <RequestsLine rows={inbox.requests} onPress={() => setAsking(true)} /> : null}
              {missing ? (
                <View testID="chats-some-missing" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[2] }}>
                  <Text variant="label" tone="muted" style={{ flex: 1 }}>{tr('chats.someMissing')}</Text>
                  <Button label={tr('common.retry')} variant="secondary" size="sm" full={false} onPress={() => void inbox.refresh()} />
                </View>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            inbox.waitingFor(shown) && !problem ? (
              <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
            ) : problem ? (
              <EmptyState icon="wifi-off" title={errorMessage(problem)} action={{ label: tr('common.retry'), variant: 'secondary', onPress: () => void inbox.refresh() }} alert testID="chats-error" />
            ) : needle ? (
              <EmptyState icon="search" title={tr('chats.noMatch')} action={{ label: tr('common.clear'), variant: 'secondary', onPress: () => setSearch('') }} testID="chats-no-match" />
            ) : (
              <EmptyState icon={empty[tab].icon} title={tr(`chats.empty.${tab}.title`)} body={empty[tab].body} action={empty[tab].action} testID="chats-empty" />
            )
          }
          renderItem={({ item }) => (
            <Row row={item} locale={i18n.language} busy={busy === item.key} onPress={() => void open(item)} />
          )}
        />
      <ActionSheet
        visible={starting}
        title={tr('chats.new')}
        onClose={() => setStarting(false)}
        testID="chats-new-sheet"
        actions={[
          { key: 'friend', label: tr('chats.startFriend'), icon: 'user', onPress: () => router.push('/account/friends') },
          { key: 'nearby', label: tr('chats.startNearby'), icon: 'map-pin', onPress: () => router.push('/nearby') },
          { key: 'group', label: tr('chats.startGroup'), icon: 'users', onPress: () => router.push('/study-groups/new') },
          { key: 'nia', label: tr('nia.ask'), icon: 'sparkles', onPress: () => router.push('/nia') },
        ]}
      />
    </SafeAreaView>
  );
}

/** The three kinds of chat in one track, each as wide as its words; a blue dot says there is something unread. None is chosen while searching. */
function Filters({ items, selected, onSelect, label }: { items: { key: Filter; text: string; count: number }[]; selected: Filter | null; onSelect: (key: Filter) => void; label: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const dark = t.name === 'dark';
  // On a small phone the names only fit with smaller words and less room around them.
  const tight = useWindowDimensions().width < 360;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', marginHorizontal: t.space[4], marginTop: t.space[3], marginBottom: t.space[2], padding: 3, borderRadius: 14, backgroundColor: dark ? t.colors.surface : t.colors.surfaceRaised }}>
      {items.map(({ key, text, count }) => {
        const on = key === selected;
        return (
          <Pressable
            key={key}
            onPress={() => {
              if (!on) selection();
              onSelect(key);
            }}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={count ? `${text}, ${tr('chats.unread', { count })}` : text}
            testID={`chats-tab-${key}`}
            style={{ minHeight: 40, flexGrow: 1, flexShrink: 1, minWidth: 0, paddingHorizontal: tight ? 5 : 8, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? t.colors.border : 'transparent', backgroundColor: on ? (dark ? t.colors.surfaceRaised : t.colors.surface) : 'transparent' }}
          >
            <Text variant="label" weight={on ? 'bold' : 'semibold'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15} style={[{ color: on ? t.colors.text : t.colors.textMuted }, tight ? { fontSize: 12, letterSpacing: -0.2 } : null]}>{text}</Text>
            {count ? <View testID={`chats-tab-${key}-dot`} style={{ position: 'absolute', top: 5, right: 5, width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.link }} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** "2 message requests" with the faces of who asked: one line, only while there are any. */
function RequestsLine({ rows, onPress }: { rows: InboxRow[]; onPress: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const words = tr('chats.requestsLine', { count: rows.length });
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={words} testID="chats-requests-line" style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border, opacity: pressed ? 0.6 : 1 })}>
      <View aria-hidden style={{ flexDirection: 'row' }}>
        {rows.slice(0, 2).map((r, n) => (
          <View key={r.key} style={{ marginLeft: n ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: t.colors.background }}>
            <Avatar name={r.title} uri={r.image} size={28} />
          </View>
        ))}
      </View>
      <Text weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{words}</Text>
      <Icon name="chevron-right" size={18} color={t.colors.textMuted} />
    </Pressable>
  );
}

const unreadOf = (rows: InboxRow[]) => rows.reduce((n, r) => n + (r.unread > 0 ? 1 : 0), 0);

const KIND_ICON: Record<Exclude<PreviewKind, 'removed'>, IconName> = { photo: 'image', video: 'video', voice: 'mic', file: 'paperclip' };

/** One chat, flat on the page: picture, name, last message, and the time with what is unread. */
function Row({ row, onPress, busy, locale, request }: { row: InboxRow; onPress: () => void; busy: boolean; locale: string; request?: { accept: () => void; decline: () => void } }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const kind = row.previewKind ?? null;
  const words = kind === 'removed' ? tr('chats.removed') : kind ? (kind === 'photo' && row.kind !== 'direct' && photoCaption(row.preview ?? '', tr('chats.photo'))) || tr(`chats.${kind}`) : row.preview;
  const icon = kind && kind !== 'removed' ? KIND_ICON[kind] : null;
  const who = !words ? '' : row.author === 'you' ? `${tr('chats.you')}: ` : row.author && row.kind !== 'direct' ? `${plainName(row.author)}: ` : '';
  const preview = words ? `${who}${words}` : request ? tr('chats.wantsToMessage') : row.kind !== 'direct' ? tr('chats.noMessages') : tr('chats.sayHello');
  const unread = row.unread > 0;
  const dated = row.kind !== 'direct' && !!row.subjectType && !isCommunityChat(row);
  const about = !dated ? '' : [
    tr(`chats.badge.${row.subjectType}`, { defaultValue: '' }),
    row.archived ? tr('chats.leftReadOnly') : row.startsAt ? new Date(row.startsAt).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: PLACE_ZONE }) : '',
    !row.archived && row.lifecycle ? tr(`chats.lifecycle.${row.lifecycle}`) : '',
  ].filter(Boolean).join(' · ');
  const ink = unread ? t.colors.text : t.colors.textMuted;
  return (
    <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border }}>
      <Pressable
        onPress={onPress}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={[row.title, preview, about, unread ? tr('chats.unread', { count: row.unread }) : ''].filter(Boolean).join(', ')}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 76, paddingVertical: t.space[3], opacity: pressed ? 0.6 : 1 })}
        testID={`chat-row-${row.key}`}
      >
        <Avatar name={row.title} uri={row.image} size={52} square={row.kind !== 'direct'} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>{row.title}</Text>
            {row.muted ? <Icon name="bell-off" size={14} color={t.colors.textMuted} /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {icon && who ? <Text variant="label" weight={unread ? 'semibold' : undefined} numberOfLines={1} style={{ color: ink, flexShrink: 1 }}>{who.trim()}</Text> : null}
            {icon ? <Icon name={icon} size={16} color={ink} testID={`chat-row-icon-${kind}`} /> : null}
            <Text variant="label" weight={unread ? 'semibold' : undefined} numberOfLines={1} style={{ color: ink, flexShrink: 1 }}>{icon ? words : preview}</Text>
          </View>
          {about ? <Text variant="caption" tone="muted" numberOfLines={1}>{about}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end', alignSelf: 'flex-start', gap: 6, paddingTop: 2 }}>
          <Text variant="caption" tone={unread ? 'default' : 'muted'} maxFontSizeMultiplier={1.3}>{inboxTime(row.at, locale)}</Text>
          {busy ? (
            <Loader size="small" color={t.colors.primary} />
          ) : unread ? (
            <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: row.muted ? t.colors.textFaint : t.colors.link, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="micro" weight="bold" tabular maxFontSizeMultiplier={1.1} style={{ lineHeight: 16, color: row.muted ? t.colors.background : t.colors.onLink }}>{row.unread > 99 ? '99+' : row.unread}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      {request ? (
        <View style={{ flexDirection: 'row', gap: t.space[2], paddingLeft: 52 + t.space[3], paddingBottom: t.space[3] }}>
          <View style={{ flex: 1 }}>
            <Button label={tr('chats.accept')} variant="success" onPress={request.accept} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={tr('chats.decline')} variant="dangerOutline" onPress={request.decline} disabled={busy} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
