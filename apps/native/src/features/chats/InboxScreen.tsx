import { useDockSpace } from '@/ui/dock';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { plainName } from '@/core/names';
import { ActionSheet, Button, EmptyState, Icon, OfflineBanner, Text, useTheme, type IconName } from '@/ui';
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

export const INBOX_TABS = ['personal', 'groups', 'activities', 'requests'] as const;
type Tab = (typeof INBOX_TABS)[number];

/** How many of the newest chats in each list are loaded ahead of a tap. */
const PREFETCH_TOP = 6;

/**
 * Chats, as on the website: Personal, Communities (community and group chats),
 * Activities & Events (one chat per activity or event) and message Requests,
 * newest first, updated live.
 */
export function InboxScreen({ open: asked, onOpened }: { open?: Tab; onOpened?: () => void } = {}) {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const inbox = useInbox();
  const pull = usePullRefresh(inbox.refresh);
  const [tab, setTab] = useState<Tab>(asked ?? 'personal');
  // A link can ask for one tab. It is used once, so the same link works again later.
  useEffect(() => {
    if (!asked) return;
    setTab(asked);
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const rows = useMemo(() => {
    const list = tab === 'personal' ? inbox.personal : tab === 'groups' ? inbox.groups : tab === 'activities' ? inbox.activities : inbox.requests;
    const needle = search.trim().toLowerCase();
    return needle ? list.filter((r) => r.title.toLowerCase().includes(needle)) : list;
  }, [tab, inbox.personal, inbox.groups, inbox.activities, inbox.requests, search]);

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

  const counts = { personal: unreadOf(inbox.personal), groups: unreadOf(inbox.groups), activities: unreadOf(inbox.activities), requests: inbox.requests.length };
  const failed = (!!inbox.error || (tab === 'activities' && !!inbox.tripsError)) && rows.length === 0;
  const friends = { label: tr('chats.findFriends'), onPress: () => router.push('/account/friends') };
  const explore = { label: tr('chats.findJoin'), onPress: () => router.navigate('/') };
  const empty = {
    personal: { icon: 'message-circle', body: tr('chats.findFriendsBody'), action: friends },
    groups: { icon: 'users', body: tr('chats.empty.groups.body'), action: explore },
    activities: { icon: 'calendar-days', body: tr('chats.empty.activities.body'), action: explore },
    requests: { icon: 'mail', body: tr('chats.empty.requests.body'), action: friends },
  } as const;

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
      <ScrollTabs
        label={tr('chats.title')}
        selected={tab}
        onSelect={setTab}
        items={[
          { key: 'personal', text: tr('chats.personal'), count: counts.personal },
          { key: 'groups', text: tr('chats.communities'), count: counts.groups },
          { key: 'activities', text: tr('chats.activities'), count: counts.activities },
          { key: 'requests', text: tr('chats.requests'), count: counts.requests },
        ]}
      />
      {inbox.loading ? (
        <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: t.space[4], flexGrow: 1, paddingBottom: t.space[4] + dock }}
          refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
          ListHeaderComponent={<View style={{ paddingVertical: t.space[1] }}><PushPrompt /></View>}
          ListEmptyComponent={
            failed ? (
              <EmptyState icon="wifi-off" title={errorMessage(inbox.error)} action={{ label: tr('common.retry'), variant: 'secondary', onPress: () => void inbox.refresh() }} alert testID="chats-error" />
            ) : search ? (
              <EmptyState icon="search" title={tr('chats.noMatch')} action={{ label: tr('common.clear'), variant: 'secondary', onPress: () => setSearch('') }} testID="chats-no-match" />
            ) : (
              <EmptyState icon={empty[tab].icon} title={tr(`chats.empty.${tab}.title`)} body={empty[tab].body} action={empty[tab].action} testID="chats-empty" />
            )
          }
          renderItem={({ item }) => (
            <Row
              row={item}
              locale={i18n.language}
              busy={busy === item.key}
              onPress={() => void open(item)}
              request={tab === 'requests' ? { accept: () => void answer(item, true), decline: () => void answer(item, false) } : undefined}
            />
          )}
        />
      )}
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

/** Four pills that scroll sideways on small phones, so no word is ever cut; the chosen one moves into view. */
function ScrollTabs({ items, selected, onSelect, label }: { items: { key: Tab; text: string; count: number }[]; selected: Tab; onSelect: (key: Tab) => void; label: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const starts = useRef<Partial<Record<Tab, number>>>({});
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="tablist" accessibilityLabel={label} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: t.space[2], paddingHorizontal: t.space[4], paddingTop: t.space[3], paddingBottom: t.space[2] }}>
      {items.map(({ key, text, count }) => {
        const on = key === selected;
        return (
          <Pressable
            key={key}
            onLayout={(e) => { starts.current[key] = e.nativeEvent.layout.x; }}
            onPress={() => {
              onSelect(key);
              row.current?.scrollTo?.({ x: Math.max(0, (starts.current[key] ?? 0) - t.space[10]), animated: true });
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={count ? `${text}, ${key === 'requests' ? count : tr('chats.unread', { count })}` : text}
            testID={`chats-tab-${key}`}
            style={{ minHeight: 44, flexShrink: 0, flexDirection: 'row', gap: 7, paddingHorizontal: t.space[4], borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.colors.primary : t.colors.surface, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border }}
          >
            <Text variant="label" weight="semibold" style={{ color: on ? t.colors.onPrimary : t.colors.text }}>{text}</Text>
            {count ? (
              <View testID={`chats-tab-${key}-count`} style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.colors.onPrimary : t.colors.primary }}>
                <Text variant="micro" weight="bold" tabular maxFontSizeMultiplier={1.1} style={{ lineHeight: 15, color: on ? t.colors.primary : t.colors.onPrimary }}>{count > 99 ? '99+' : count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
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
    row.archived ? tr('chats.leftReadOnly') : row.startsAt ? new Date(row.startsAt).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }) : '',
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
            <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: row.muted ? t.colors.textFaint : t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="micro" weight="bold" tabular maxFontSizeMultiplier={1.1} style={{ lineHeight: 16, color: row.muted ? t.colors.background : t.colors.onPrimary }}>{row.unread > 99 ? '99+' : row.unread}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      {request ? (
        <View style={{ flexDirection: 'row', gap: t.space[2], paddingLeft: 52 + t.space[3], paddingBottom: t.space[3] }}>
          <View style={{ flex: 1 }}>
            <Button label={tr('chats.accept')} onPress={request.accept} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={tr('chats.decline')} variant="secondary" onPress={request.decline} disabled={busy} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
