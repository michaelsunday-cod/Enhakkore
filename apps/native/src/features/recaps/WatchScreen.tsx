import type { Recap } from '@enhakkore/api-client';
import { router, useFocusEffect, useLocalSearchParams, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, FlatList, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon, IconButton, Loader, Text, useReducedMotion, useTheme } from '@/ui';
import { setDarkSigns } from '../../../modules/system-bars';
import { RecapReel } from './RecapReel';
import { flattenRecaps, useRecaps } from './data';
import { placeInFeed, showInFeed, takePlace, type Place } from './reels';

const GROW = { duration: 340, easing: Easing.bezier(0.3, 0.75, 0.2, 1) } as const;

/**
 * Recaps in full screen, one after another. The one that was tapped grows out of its card;
 * Back, the arrow or a swipe to the right puts the last one seen back into its own.
 */
export function WatchScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { id } = useLocalSearchParams<{ id: string }>();
  const feed = useRecaps({});
  const items = flattenRecaps(feed.data?.pages);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [place, setPlace] = useState<Place | null>(takePlace);
  const [first] = useState(() => Math.max(0, items.findIndex((r) => r.id === id)));
  const at = useRef(first);
  const list = useRef<FlatList<Recap>>(null);
  const closing = useRef(false);
  const open = useSharedValue(reduce || !place ? 1 : 0);
  const fade = useSharedValue(1);

  useEffect(() => {
    if (box) open.value = reduce ? 1 : withTiming(1, GROW);
  }, [!!box, reduce, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/')), []);
  const close = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    const current = now.current[at.current];
    const back = reduce || !current ? null : await placeInFeed(current.id);
    if (reduce) return leave();
    if (!back) {
      fade.value = withTiming(0, { duration: 180 }, () => scheduleOnRN(leave));
      return;
    }
    setPlace(back);
    open.value = withTiming(0, GROW, () => scheduleOnRN(leave));
  }, [reduce, leave, fade, open]);
  const now = useRef(items);
  now.current = items;

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        void close();
        return true;
      });
      setDarkSigns(false);
      return () => {
        sub.remove();
        setDarkSigns(t.name !== 'dark');
      };
    }, [close, t.name]),
  );

  const W = box?.width ?? 0;
  const H = box?.height ?? 0;
  const p = place ?? { x: 0, y: 0, width: W, height: H };
  const frame = useAnimatedStyle(() => {
    const o = open.value;
    const mix = (a: number, b: number) => a + (b - a) * o;
    return { opacity: fade.value, left: mix(p.x, 0), top: mix(p.y, 0), width: mix(p.width, W), height: mix(p.height, H), borderRadius: mix(18, 0) };
  });
  const inside = useAnimatedStyle(() => {
    const o = open.value;
    const w = p.width + (W - p.width) * o;
    const h = p.height + (H - p.height) * o;
    const scale = Math.max(w / Math.max(1, W), h / Math.max(1, H));
    return { left: (w - W) / 2, top: (h - H) / 2, transform: [{ scale }] };
  });
  const behind = useAnimatedStyle(() => ({ opacity: open.value * fade.value }));
  const buttons = useAnimatedStyle(() => ({ opacity: Math.max(0, open.value * 2 - 1) * fade.value }));

  const moved = (y: number) => {
    const next = Math.round(y / Math.max(1, H));
    if (next === at.current || !now.current[next]) return;
    at.current = next;
    showInFeed(now.current[next].id);
  };

  return (
    <View testID="recap-watch" style={{ flex: 1 }} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {focused ? <StatusBar style="light" /> : null}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.background }, behind]} />
      {box ? (
        <Animated.View style={[{ position: 'absolute', overflow: 'hidden', backgroundColor: t.colors.header }, frame]}>
          <Animated.View style={[{ position: 'absolute', width: W, height: H }, inside]}>
            {items.length ? (
              <FlatList
                ref={list}
                data={items}
                keyExtractor={(r) => r.id}
                pagingEnabled
                initialScrollIndex={Math.min(first, items.length - 1)}
                getItemLayout={(_, index) => ({ index, length: H, offset: H * index })}
                showsVerticalScrollIndicator={false}
                scrollEventThrottle={32}
                onScroll={(e) => moved(e.nativeEvent.contentOffset.y)}
                windowSize={3}
                initialNumToRender={1}
                onEndReachedThreshold={1}
                onEndReached={() => {
                  if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
                }}
                testID="watch-list"
                renderItem={({ item, index }) => (
                  <RecapReel
                    full
                    recap={item}
                    width={W}
                    height={H}
                    top={insets.top}
                    bottom={insets.bottom}
                    onSwipeAway={() => void close()}
                    onRemoved={() => void close()}
                    footer={
                      items[index + 1] ? (
                        <Pressable onPress={() => list.current?.scrollToIndex({ index: index + 1, animated: !reduce })} accessibilityRole="button" testID="watch-next" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.colors.onImage }}>
                          <Text weight="semibold" numberOfLines={1} style={{ flex: 1, color: t.colors.onImage }}>{tr('recaps.next', { title: items[index + 1].activity.title })}</Text>
                          <Icon name="chevron-down" size={20} color={t.colors.onImage} />
                        </Pressable>
                      ) : null
                    }
                  />
                )}
              />
            ) : (
              <Loader style={{ marginTop: H / 2 }} color={t.colors.onImage} accessibilityLabel={tr('common.loading')} />
            )}
          </Animated.View>
        </Animated.View>
      ) : null}
      <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', left: 10, top: insets.top + 24 }, buttons]}>
        <IconButton icon="chevron-left" label={tr('common.back')} variant="overlay" onPress={() => void close()} testID="watch-close" />
      </Animated.View>
    </View>
  );
}
