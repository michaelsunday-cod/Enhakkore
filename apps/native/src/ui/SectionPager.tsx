import { rubberBand } from '@enhakkore/design-tokens/redesign';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from './motion';

export interface SectionPagerProps {
  index: number;
  onIndex: (index: number) => void;
  /** Where the pages are, in pages: 1.5 is half way between the second and the third. The tabs' line follows it. */
  progress: SharedValue<number>;
  /** One for each page. A page is drawn when it is first needed and then kept, with its place in the list. */
  pages: { key: string; render: () => ReactNode }[];
  /** Pulled well past the first page: the full-screen reels close with it. */
  onPastStart?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SETTLE = { stiffness: 260, damping: 30, mass: 1 } as const;
/** The pages next to the open one are drawn a little later, so a swipe never shows an empty page. */
const NEIGHBOURS_AFTER = 1200;

/** The page a swipe ends on: one step at most, by where it would coast to. */
export function pageAfter(from: number, moved: number, speed: number, width: number, count: number): number {
  'worklet';
  const coast = moved + speed * 0.15;
  const step = coast < -width * 0.4 ? 1 : coast > width * 0.4 ? -1 : 0;
  return Math.min(count - 1, Math.max(0, from + step));
}

/** Pages side by side that follow the finger. The first and last give a little and spring back. */
export function SectionPager({ index, onIndex, progress, pages, onPastStart, style, testID }: SectionPagerProps) {
  const reduce = useReducedMotion();
  const window = useWindowDimensions().width;
  const [width, setWidth] = useState(window);
  const count = pages.length;
  const from = useSharedValue(index);
  const at = useSharedValue(index);
  useLayoutEffect(() => {
    at.value = index;
  }, [index, at]);

  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set([index]));
  const need = useCallback((wanted: number[]) => setSeen((old) => (wanted.every((i) => old.has(i)) ? old : new Set([...old, ...wanted]))), []);
  if (!seen.has(index)) setSeen(new Set([...seen, index]));
  const around = useCallback((i: number) => need([i - 1, i, i + 1].filter((n) => n >= 0 && n < count)), [need, count]);
  useEffect(() => {
    const id = setTimeout(() => around(index), NEIGHBOURS_AFTER);
    return () => clearTimeout(id);
  }, [index, around]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      progress.value = index;
      return;
    }
    progress.value = reduce ? index : withSpring(index, SETTLE);
  }, [index, reduce, progress]);

  const settle = useCallback((next: number, speed: number, past: boolean) => {
    if (past && onPastStart) {
      onPastStart();
      return;
    }
    if (next !== index) onIndex(next);
    // The effect above carries it to a new page; the same page springs back from here.
    else progress.value = reduce ? index : withSpring(index, { ...SETTLE, velocity: speed });
  }, [index, onIndex, onPastStart, progress, reduce]);

  const pan = usePanGesture({
    testID: testID ? `${testID}-pan` : undefined,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onBegin: () => {
      'worklet';
      from.value = progress.value;
    },
    onActivate: () => {
      'worklet';
      cancelAnimation(progress);
      from.value = progress.value;
      scheduleOnRN(around, at.value);
    },
    onUpdate: (e) => {
      'worklet';
      const w = Math.max(1, width);
      const raw = from.value - e.translationX / w;
      const low = Math.max(0, at.value - 1);
      const high = Math.min(count - 1, at.value + 1);
      progress.value = raw < low ? low + rubberBand((raw - low) * w, 90) / w : raw > high ? high + rubberBand((raw - high) * w, 90) / w : raw;
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.canceled) return;
      const next = pageAfter(at.value, e.translationX, e.velocityX, width, count);
      const past = at.value === 0 && (e.translationX > 80 || (e.translationX > 20 && e.velocityX > 700));
      scheduleOnRN(settle, next, -e.velocityX / Math.max(1, width), past);
    },
    onFinalize: (e) => {
      'worklet';
      if (e.canceled && Math.abs(progress.value - at.value) > 0.001) scheduleOnRN(settle, at.value, 0, false);
    },
  });

  const row = useAnimatedStyle(() => ({ transform: [{ translateX: -progress.value * width }] }));

  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View testID={testID} collapsable={false} style={[styles.box, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width || window)}>
        <Animated.View style={[styles.row, { width: width * count }, row]}>
          {pages.map((page, i) => (
            <View key={page.key} aria-hidden={i !== index} style={{ width }}>
              {seen.has(i) ? page.render() : null}
            </View>
          ))}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({ box: { flex: 1, overflow: 'hidden' }, row: { flex: 1, flexDirection: 'row' } });
