import type { GroupSummary } from '@enhakkore/api-client';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { sized } from '@/core/images';
import { BackButton, CountBadge, EmptyState, Icon, IconButton, OfflineBanner, PressableScale, PullRefresh, SearchField, SegmentedTabs, Text, usePullRefresh, useTheme } from '@/ui';
import { findCommunities } from '../explore/open';
import { absolute } from '../impact/data';
import { appPathFor, plainStatus, useMyExperiences, type MyExperiences } from './records';
import { Loading } from './ui';

export interface MyCommunity {
  href: string;
  name: string;
  /** The member looks after it: owner, admin or moderator. */
  run: boolean;
  /** Asked to join and not answered yet. */
  waiting: string | null;
  image: string | null;
  unread: number;
}

/** What the member belongs to, with the picture and unread count that Chats has for it. Those waiting for an answer come last. */
export function myCommunities(rows: MyExperiences['communities'], chats: Pick<GroupSummary, 'href' | 'image' | 'unreadCount'>[] = []): MyCommunity[] {
  const chat = new Map(chats.map((c) => [c.href, c]));
  const all = rows.map((c) => ({
    href: c.href,
    name: c.name,
    run: ['OWNER', 'ADMIN', 'MODERATOR'].includes(c.role),
    waiting: c.status === 'PENDING' ? c.status : null,
    image: absolute(chat.get(c.href)?.image),
    unread: chat.get(c.href)?.unreadCount ?? 0,
  }));
  return [...all.filter((c) => !c.waiting), ...all.filter((c) => c.waiting)];
}

const PICTURE = 56;
type Tab = 'joined' | 'run';

/** My communities: every one the member joined or looks after, with a search over both. */
export function MyCommunitiesScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const mine = useMyExperiences();
  const chats = useQuery({ queryKey: ['chats', 'groups'], queryFn: () => api.chats.groups(), staleTime: 5_000 });
  const pull = usePullRefresh(async () => {
    await Promise.all([mine.refetch(), chats.refetch()]);
  });
  const [tab, setTab] = useState<Tab>('joined');
  const [words, setWords] = useState('');
  const all = useMemo(() => myCommunities(mine.data?.communities ?? [], chats.data?.items), [mine.data, chats.data]);
  const wanted = words.trim().toLocaleLowerCase();
  const shown = wanted ? all.filter((c) => c.name.toLocaleLowerCase().includes(wanted)) : all.filter((c) => c.run === (tab === 'run'));
  const count = (run: boolean) => all.filter((c) => !c.waiting && c.run === run).length;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="my-communities-screen">
      <OfflineBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
        <BackButton />
        <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{tr('acct.experiences.communities')}</Text>
        <IconButton icon="plus" label={tr('acct.experiences.findCommunity')} onPress={findCommunities} testID="my-communities-find" />
      </View>
      {all.length ? (
        <View style={{ paddingHorizontal: t.space[4], paddingBottom: t.space[2], gap: t.space[3] }}>
          <SearchField value={words} onChangeText={setWords} placeholder={tr('me.communities.search')} testID="my-communities-search" />
          {wanted ? null : (
            <SegmentedTabs<Tab>
              label={tr('acct.experiences.communities')}
              variant="underline"
              selected={tab}
              onSelect={setTab}
              testID="my-communities-tab"
              items={[
                { key: 'joined', label: tr('me.communities.joined', { count: count(false) }) },
                { key: 'run', label: tr('me.communities.run', { count: count(true) }) },
              ]}
            />
          )}
        </View>
      ) : null}
      <FlatList
        data={shown}
        keyExtractor={(c) => c.href}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: t.space[4], paddingBottom: t.space[10] }}
        refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
        ListEmptyComponent={
          !mine.data ? (
            <Loading query={mine} />
          ) : wanted ? (
            <EmptyState icon="search" title={tr('me.communities.noMatch')} action={{ label: tr('me.communities.clear'), onPress: () => setWords('') }} testID="my-communities-none-found" />
          ) : tab === 'run' && all.length ? (
            <EmptyState icon="users" title={tr('me.communities.noneRun')} testID="my-communities-none-run" />
          ) : (
            <EmptyState icon="users" title={tr('me.communities.none')} action={{ label: tr('acct.experiences.findCommunity'), onPress: findCommunities }} testID="my-communities-none" />
          )
        }
        renderItem={({ item: c }) => {
          const path = appPathFor(c.href);
          const waiting = c.waiting ? tr(`acct.status.${c.waiting}`, { defaultValue: plainStatus(c.waiting) }) : null;
          return (
            <PressableScale
              disabled={!path}
              onPress={() => path && router.push(path as never)}
              accessibilityRole="button"
              accessibilityLabel={[c.name, waiting, c.unread ? tr('me.communities.unread', { count: c.unread }) : null].filter(Boolean).join(', ')}
              testID={`my-community-${c.href.split('/').pop()}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[2], minHeight: PICTURE + 16 }}
            >
              <View style={{ width: PICTURE, height: PICTURE, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}>
                {c.image ? <Image source={{ uri: sized(c.image, PICTURE) }} style={{ width: PICTURE, height: PICTURE }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Icon name="users" size={22} />}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text weight="bold" numberOfLines={2}>{c.name}</Text>
                {waiting ? <Text variant="caption" tone="muted">{waiting}</Text> : null}
              </View>
              {c.unread ? <CountBadge badge={c.unread} /> : <Icon name="chevron-right" size={18} color={t.colors.textFaint} />}
            </PressableScale>
          );
        }}
      />
    </SafeAreaView>
  );
}
