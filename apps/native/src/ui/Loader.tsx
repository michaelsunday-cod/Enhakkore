import { MARK_THREADS, MARK_VIEWBOX, WEAVE_REST_MS, WEAVE_SPIN_MS, weaveLoop, weaveRest, weaveSpin } from '@enhakkore/shared';
import { useEffect, useRef } from 'react';
import { View, type ViewProps } from 'react-native';
import Animated, { Easing, ReduceMotion, cancelAnimation, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useReducedMotion } from './motion';
import { useTheme } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const WHOLE = MARK_THREADS.join('');
/** Rounds before it rests by itself: over 25 minutes, so nothing is ever left moving for good. */
const ROUNDS = 1000;
/** The logo exactly as loading starts from it. */
const START = weaveLoop([0, 1, 0]);

export interface LoaderProps extends Omit<ViewProps, 'children'> {
  /** 'small' (20, default), 'large' (36) or a size in points. */
  size?: 'small' | 'large' | number;
  /** Default: the theme's words. */
  color?: string;
}

/**
 * Loading: the logo's three threads loosen, circle and weave back, for as long as it is on screen.
 * It takes the place of the phone's own spinner everywhere. It runs on the UI thread, so it stays
 * smooth while the app is busy. With reduced motion the whole logo stands still and gently fades.
 */
export function Loader({ size = 'small', color, style, ...rest }: LoaderProps) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} testID="loader" {...rest} style={[{ alignItems: 'center', justifyContent: 'center' }, style]}>
      <WeaveSpinner size={size === 'small' ? 20 : size === 'large' ? 36 : size} color={color} />
    </View>
  );
}

/** Only the drawing. With `running` false it carries on at the speed it has and comes to rest as the whole logo. */
export function WeaveSpinner({ size, color, running = true }: { size: number; color?: string; running?: boolean }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const fill = color ?? t.colors.text;
  return reduce ? <Fading size={size} fill={fill} running={running} /> : <Circling size={size} fill={fill} running={running} />;
}

function Circling({ size, fill, running }: { size: number; fill: string; running: boolean }) {
  // How far into a round, and once it is over, how long it has been coming to rest.
  const round = useSharedValue(0);
  const rest = useSharedValue(running ? -1 : WEAVE_REST_MS);
  const moved = useRef(false);
  useEffect(() => {
    if (running) {
      moved.current = true;
      rest.value = -1;
      round.value = 0;
      round.value = withRepeat(withTiming(WEAVE_SPIN_MS, { duration: WEAVE_SPIN_MS, easing: Easing.linear }), ROUNDS);
    } else if (moved.current) {
      cancelAnimation(round);
      rest.value = 0;
      rest.value = withTiming(WEAVE_REST_MS, { duration: WEAVE_REST_MS, easing: Easing.linear });
    }
  }, [running, round, rest]);
  useEffect(
    () => () => {
      cancelAnimation(round);
      cancelAnimation(rest);
    },
    [round, rest],
  );
  const threads = useAnimatedProps(() => ({ d: weaveLoop(rest.value < 0 ? weaveSpin(round.value) : weaveRest(round.value, rest.value)) }));
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEWBOX} accessible={false}>
      <AnimatedPath d={START} animatedProps={threads} fill={fill} />
    </Svg>
  );
}

function Fading({ size, fill, running }: { size: number; fill: string; running: boolean }) {
  const show = useSharedValue(1);
  useEffect(() => {
    // Only a slow fade, nothing moves, so it is shown when the phone asks for less motion too.
    show.value = running
      ? withRepeat(withTiming(0.4, { duration: 1100, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never }), ROUNDS, true, undefined, ReduceMotion.Never)
      : 1;
    return () => cancelAnimation(show);
  }, [running, show]);
  const fade = useAnimatedStyle(() => ({ opacity: show.value }));
  return (
    <Animated.View style={fade}>
      <Svg width={size} height={size} viewBox={MARK_VIEWBOX} accessible={false}>
        <Path d={WHOLE} fill={fill} />
      </Svg>
    </Animated.View>
  );
}
