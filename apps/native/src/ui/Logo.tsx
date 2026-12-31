import { MARK_THREADS, MARK_VIEWBOX, WEAVE_OPEN_MS, weaveOpening } from '@enhakkore/shared';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { introPlaying, landOn, onIntro } from './introLanding';
import { timing, useReducedMotion } from './motion';
import { Text } from './Text';
import { useTheme } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const MARK = MARK_THREADS.join('');

/**
 * The Enhakkore mark, the Weave: three identical threads going over and under each other. A single colour (the theme's own words unless told otherwise), so it is crisp at
 * every size and sits on any ground. The shape is shared with the website (packages/shared/src/brand).
 */
export function BrandMark({ size = 64, color, opacity }: { size?: number; color?: string; opacity?: number }) {
  const t = useTheme();
  const fill = color ?? t.colors.text;
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEWBOX} accessible={false} opacity={opacity}>
      <Path d={MARK} fill={fill} />
    </Svg>
  );
}

/** The three threads weaving into the mark, driven by a clock in milliseconds. */
export function WeavingMark({ clock, size, color }: { clock: SharedValue<number>; size: number; color: string }) {
  const threads = useAnimatedProps(() => ({ d: weaveOpening(clock.value) }));
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEWBOX} accessible={false} style={{ overflow: 'visible' }}>
      <AnimatedPath d="" animatedProps={threads} fill={color} />
    </Svg>
  );
}

/** The mark weaving itself once as it appears; with reduced motion, or when the opening lands on it, it is simply there. */
export function BrandMarkIn({ size, color }: { size: number; color: string }) {
  const reduce = useReducedMotion();
  const [still] = useState(() => reduce || introPlaying());
  const clock = useSharedValue(still ? WEAVE_OPEN_MS : 0);
  useEffect(() => {
    if (!still) clock.value = withTiming(WEAVE_OPEN_MS, { duration: WEAVE_OPEN_MS, easing: Easing.linear, reduceMotion: ReduceMotion.System });
  }, [clock, still]);
  return still ? <LandingMark size={size} color={color} /> : <WeavingMark clock={clock} size={size} color={color} />;
}

/** The mark where the opening comes to rest: hidden until the moving one arrives, so there is only ever one. */
export function LandingMark({ size, color }: { size: number; color?: string }) {
  const t = useTheme();
  const fill = color ?? t.colors.text;
  const box = useRef<ComponentRef<typeof View>>(null);
  const playing = useSyncExternalStore(onIntro, introPlaying, introPlaying);
  useEffect(() => landOn({ box, size, color: fill }), [size, fill]);
  return (
    <View ref={box} testID="intro-landing" collapsable={false} style={{ width: size, height: size, opacity: playing ? 0 : 1 }}>
      <BrandMark size={size} color={fill} />
    </View>
  );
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
