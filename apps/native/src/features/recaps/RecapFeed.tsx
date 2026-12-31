import type { Recap } from '@enhakkore/api-client';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { Button, Card, Text, useTheme } from '@/ui';
import { useDockSpace } from '@/ui/dock';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { RecapReel } from './RecapReel';
import { flattenRecaps, useRecaps } from './data';
import { growFrom, setFeed, type Place } from './reels';

const EDGE = 16;
const GAP = 12;

/** Explore's first tab: recaps as large cards, newest first, with the next one showing. A tap opens it in full screen. */
export function RecapFeed() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const dock = useDockSpace();
  const screen = useWindowDimensions();
  const [box, setBox] = useState(0);
  const feed = useRecaps({});
  const pull = usePullRefresh(feed.refetch);
  const items = flattenRecaps(feed.data?.pages);
  const width = Math.min(screen.width, 560) - EDGE * 2;
  const room = (box || screen.height * 0.8) - dock - GAP * 2;
  // One recap on its own fills the page. With more, each is as tall as the space above the bar allows, less the top of the next one.
  const alone = items.length === 1 && !feed.hasNextPage;
  const height = Math.round(Math.max(360, alone ? room : Math.min(width * 1.64, room - 24)));

  const list = useRef<FlatList<Recap>>(null);
  const cards = useRef(new Map<string, ComponentRef<typeof View>>());
  const now = useRef(items);
  now.current = items;
  const place = (id: string) =>
    new Promise<Place | null>((resolve) => {
      const card = cards.current.get(id);
      if (!card) return resolve(null);
      // Never wait on it: without a place, the recap simply opens.
      setTimeout(() => resolve(null), 150);
      card.measureInWindow((x, y, w, h) => resolve(w && h ? { x, y, width: w, height: h } : null));
    });
  const step = useRef(place);
  step.current = place;
  useEffect(
    () =>
      setFeed({
        show: (id) => {
          const index = now.current.findIndex((r) => r.id === id);
          if (index >= 0) list.current?.scrollToIndex({ index, animated: false, viewOffset: GAP });
        },
        place: (id) => step.current(id),
      }),
    [],
  );
  const open = async (id: string) => {
    growFrom(await place(id));
    router.push({ pathname: '/recaps/watch', params: { id } } as never);
  };

  return (
    <FlatList
      ref={list}
      data={items}
      onLayout={(e) => setBox(e.nativeEvent.layout.height)}
      keyExtractor={(r) => r.id}
      getItemLayout={(_, index) => ({ index, length: height + GAP, offset: GAP + (height + GAP) * index })}
      contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: GAP, paddingBottom: (alone ? 0 : t.space[4]) + dock, alignItems: 'center' }}
      renderItem={({ item }) => (
        <View collapsable={false} ref={(node) => { if (node) cards.current.set(item.id, node); else cards.current.delete(item.id); }} style={{ height, marginBottom: GAP }}>
          <RecapReel recap={item} width={width} height={height} onOpen={() => void open(item.id)} />
        </View>
      )}
      windowSize={5}
      ListEmptyComponent={
        feed.isError ? (
          <Card style={{ alignSelf: 'stretch' }}>
            <Text>{tr('recaps.error')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void feed.refetch()} />
          </Card>
        ) : !feed.data ? (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        ) : (
          <Card testID="recaps-empty" style={{ alignSelf: 'stretch' }}>
            <Text weight="bold">{tr('recaps.emptyTitle')}</Text>
            <Text tone="muted">{tr('recaps.emptyBody')}</Text>
          </Card>
        )
      }
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
      }}
      ListFooterComponent={feed.isFetchingNextPage ? <Loader style={{ margin: t.space[4] }} color={t.colors.primary} /> : undefined}
      refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
      testID="recap-feed"
    />
  );
}
