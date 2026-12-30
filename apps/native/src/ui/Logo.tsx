import { BRAND_ON_GROUND, MARK_CANOPY, MARK_PEOPLE, MARK_VIEWBOX } from '@enhakkore/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { timing, useReducedMotion } from './motion';
import { Text } from './Text';
import { useTheme } from './theme';

/**
 * The Enhakkore mark, the meeting tree: people gathered under one shade tree and one more
 * stepping in. A single colour (the theme's own words unless told otherwise), so it is crisp at
 * every size and sits on any ground. The shape is shared with the website (packages/shared/src/brand).
 */
export function BrandMark({ size = 64, color, opacity }: { size?: number; color?: string; opacity?: number }) {
  const t = useTheme();
  const fill = color ?? t.colors.text;
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEWBOX} accessible={false} opacity={opacity}>
      <Path d={MARK_CANOPY} fill={fill} />
      {MARK_PEOPLE.map((p) => (
        <Circle key={p.id} cx={p.cx} cy={p.cy} r={p.r} fill={fill} />
      ))}
    </Svg>
  );
}

/** How long the mark takes to gather, in milliseconds. */
export const GATHER_MS = 760;

/** How far the clock is through a step that starts at `start` and lasts `length` (0 to 1). */
export function step(now: number, start: number, length: number) {
  'worklet';
  return Math.min(1, Math.max(0, (now - start) / length));
}
export function easeOut(p: number) {
  'worklet';
  return 1 - (1 - p) ** 3;
}
/** Overshoots a little, then settles. */
export function backOut(p: number) {
  'worklet';
  const c = 1.70158;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
}

/** When each person arrives, and from where (on the 100 grid). */
const ARRIVALS = {
  left: { start: 180, length: 320, x: -34, y: 0 },
  right: { start: 250, length: 320, x: 34, y: 0 },
  middle: { start: 380, length: 380, x: 0, y: 46 },
} as const;

/** One person coming in under the tree. */
function Person({ clock, person, scale, color }: { clock: SharedValue<number>; person: (typeof MARK_PEOPLE)[number]; scale: number; color: string }) {
  const from = ARRIVALS[person.id];
  const come = useAnimatedStyle(() => {
    const p = step(clock.value, from.start, from.length);
    const left = 1 - backOut(p);
    return { opacity: Math.min(1, p * 3), transform: [{ translateX: from.x * scale * left }, { translateY: from.y * scale * left }] };
  });
  const size = person.r * 2 * scale;
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: (person.cx - person.r) * scale, top: (person.cy - person.r) * scale, width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        come,
      ]}
    />
  );
}

/** The mark gathering, driven by a clock in milliseconds: the tree opens, two people walk in, the third hops up. */
export function GatheringMark({ clock, size, color = BRAND_ON_GROUND }: { clock: SharedValue<number>; size: number; color?: string }) {
  const grow = useAnimatedStyle(() => {
    const p = step(clock.value, 0, 340);
    return { opacity: Math.min(1, p * 4), transform: [{ scaleX: 0.2 + 0.8 * backOut(p) }, { scaleY: 0.08 + 0.92 * backOut(p) }] };
  });
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      {/* The tree opens from the ground up: its foot is at 54 on the 100 grid. */}
      <Animated.View style={[{ width: size, height: size, transformOrigin: '50% 54%' }, grow]}>
        <Svg width={size} height={size} viewBox={MARK_VIEWBOX}>
          <Path d={MARK_CANOPY} fill={color} />
        </Svg>
      </Animated.View>
      {MARK_PEOPLE.map((p) => (
        <Person key={p.id} clock={clock} person={p} scale={size / 100} color={color} />
      ))}
    </View>
  );
}

/** The mark gathering once as it appears; with reduced motion it is simply there. */
export function BrandMarkIn({ size, color }: { size: number; color?: string }) {
  const reduce = useReducedMotion();
  const clock = useSharedValue(reduce ? GATHER_MS : 0);
  useEffect(() => {
    clock.value = reduce ? GATHER_MS : withTiming(GATHER_MS, { duration: GATHER_MS, easing: Easing.linear, reduceMotion: ReduceMotion.System });
  }, [clock, reduce]);
  return <GatheringMark clock={clock} size={size} color={color} />;
}

/** The name, in the app's own bold letters, set close. */
export function Wordmark({ size = 18, color }: { size?: number; color?: string }) {
  const t = useTheme();
  return (
    <Text
      accessible={false}
      allowFontScaling={false}
      style={{ fontFamily: t.fonts.wordmark, fontSize: size, lineHeight: Math.round(size * 1.25), letterSpacing: size * -0.025, color: color ?? t.colors.text }}
    >
      Enhakkore
    </Text>
  );
}

/** How far the lockup rises as it appears, in points. */
const RISE = 8;

/**
 * The full lockup, the mark above the name, for update screens. It fades and rises in once
 * (a page-length 280 ms); with reduced motion it is simply there from the first frame.
 */
export function Logo({ width = 160 }: { width?: number }) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const appear = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    appear.value = reduce ? 1 : withTiming(1, timing.page);
  }, [appear, reduce]);
  const rise = useAnimatedStyle(() => ({ opacity: appear.value, transform: [{ translateY: (1 - appear.value) * RISE }] }));
  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('common.appName')}
      style={[{ alignSelf: 'center', alignItems: 'center', gap: Math.round(width * 0.05) }, rise]}
    >
      <BrandMark size={Math.round(width * 0.6)} />
      <View>
        <Wordmark size={Math.round(width * 0.19)} />
      </View>
    </Animated.View>
  );
}
