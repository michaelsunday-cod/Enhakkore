import { useEffect } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useItemLayouts } from './HRail';
import { lightTap } from './motion';
import { Text } from './Text';
import { useTheme } from './theme';

/** Words over a SectionPager. The line under them follows the finger from one word to the next, as wide as each word. */
export function SectionTabs<K extends string>({ items, selected, onSelect, progress, label, testID = 'explore-tab' }: { items: [K, string][]; selected: K; onSelect: (key: K) => void; progress: SharedValue<number>; label: string; /** Before each key. */ testID?: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const size = width < 350 ? 14 : width < 380 ? 15 : 16;
  const { layouts, onItemLayout } = useItemLayouts<K>();
  const xs = useSharedValue<number[]>([]);
  const ws = useSharedValue<number[]>([]);
  useEffect(() => {
    const spans = items.map(([key]) => layouts[key]);
    if (spans.some((s) => !s)) return;
    xs.value = spans.map((s) => s!.x);
    ws.value = spans.map((s) => s!.width);
  }, [items, layouts, xs, ws]);
  const line = useAnimatedStyle(() => {
    const n = xs.value.length;
    if (!n) return { opacity: 0 };
    const at = Array.from({ length: n }, (_, i) => i);
    const p = Math.min(n - 1, Math.max(0, progress.value));
    return { opacity: 1, width: interpolate(p, at, ws.value), transform: [{ translateX: interpolate(p, at, xs.value) }] };
  });
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.colors.borderStrong }}>
      {items.map(([key, text]) => {
        const on = key === selected;
        return (
          <Pressable
            key={key}
            onLayout={onItemLayout(key)}
            onPress={() => {
              if (!on) lightTap();
              onSelect(key);
            }}
            accessibilityRole="tab"
            accessibilityLabel={text}
            accessibilityState={{ selected: on }}
            hitSlop={{ left: 6, right: 6 }}
            testID={`${testID}-${key}`}
            style={{ minHeight: 46, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' }}
          >
            {/* The bold word holds the place, so nothing moves when the choice does. */}
            <Text aria-hidden weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontSize: size, opacity: 0 }}>{text}</Text>
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
              <Text weight={on ? 'bold' : 'regular'} numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontSize: size, color: on ? t.colors.text : t.colors.textMuted }}>{text}</Text>
            </View>
          </Pressable>
        );
      })}
      <Animated.View aria-hidden testID={`${testID}-line`} style={[{ position: 'absolute', left: 0, bottom: -1, height: 4, borderRadius: 2, backgroundColor: t.colors.text }, line]} />
    </View>
  );
}
