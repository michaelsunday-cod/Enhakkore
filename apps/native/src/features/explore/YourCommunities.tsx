import type { GroupSummary } from '@enhakkore/api-client';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, FlatList, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { sized } from '@/core/images';
import { Button, Card, Icon, IconButton, OfflineBanner, PressableScale, Text, useTheme } from '@/ui';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { useDockSpace } from '@/ui/dock';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { absolute } from '../impact/data';
import { openAppPath } from './appPath';

/** The communities a member is in, from the same list Chats uses. */
export function yourCommunities(items: GroupSummary[] | undefined): GroupSummary[] {
  return (items ?? []).filter((g) => g.subjectType === 'COMMUNITY' && !g.archived);
}

/** Every community the member is in: what "View all" beside "Your communities" opens. Back returns to Communities. */
export function YourCommunities({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const dock = useDockSpace();
  const { t: tr } = useTranslation();
  const chats = useQuery({ queryKey: ['chats', 'groups'], queryFn: () => api.chats.groups(), staleTime: 5_000 });
  const pull = usePullRefresh(chats.refetch);
  const close = useRef(onClose);
  close.current = onClose;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="your-communities">
      <OfflineBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[4], paddingBottom: 0 }}>
        <IconButton icon="arrow-left" label={tr('common.back')} onPress={onClose} testID="your-communities-close" />
        <Text variant="heading" weight="bold" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>{tr('explore.yours')}</Text>
      </View>
      <FlatList
        data={yourCommunities(chats.data?.items)}
        keyExtractor={(g) => g.subjectId}
        contentContainerStyle={{ padding: t.space[4], gap: t.space[2], paddingBottom: t.space[4] + dock }}
        refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
        ListEmptyComponent={
          chats.isError && !chats.data ? (
            <Card>
              <Text>{errorMessage(chats.error)}</Text>
              <Button label={tr('common.retry')} variant="secondary" onPress={() => void chats.refetch()} />
            </Card>
          ) : !chats.data ? (
            <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
          ) : undefined
        }
        renderItem={({ item }) => {
          const uri = absolute(item.image);
          return (
            <PressableScale onPress={() => void openAppPath(item.href, router)} accessibilityRole="button" accessibilityLabel={item.title} testID={`your-community-${item.subjectId}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: t.radius.card, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
              <View style={{ width: 56, height: 56, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}>
                {uri ? <Image source={{ uri: sized(uri, 56) }} style={{ width: 56, height: 56 }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Icon name="users" size={22} />}
              </View>
              <Text weight="bold" numberOfLines={2} style={{ flex: 1 }}>{item.title}</Text>
              <Icon name="chevron-right" size={18} color={t.colors.textFaint} />
            </PressableScale>
          );
        }}
      />
    </SafeAreaView>
  );
}
