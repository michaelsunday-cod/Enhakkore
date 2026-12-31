import { BRAND_GROUND, BRAND_ON_GROUND, WEAVE_OPEN_MS } from '@enhakkore/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { findLanding, setIntroPlaying, type Spot } from './introLanding';
import { BrandMark, WeavingMark } from './Logo';
import { useReducedMotion } from './motion';

/** On-screen size of the mark: the same as on the native splash, so the hand-over is seamless. */
export const INTRO_MARK = 136;
/** When the page starts to show through (milliseconds): just before the last thread is in place. */
export const INTRO_PLAY = WEAVE_OPEN_MS - 90;
/** How long the logo takes to glide to its place on the page, which is already showing and can be used. */
export const INTRO_GLIDE = 640;
const GROUND_FADE = 420;
/** With a place to land, the page shows this long after the logo sets off. */
const MELT_AFTER = 200;
/** The app is never kept behind the intro longer than this, even if an animation never reports back. */
const SAFETY_NET = 3000;
/** How strongly the splash screen shows the mark: the opening starts from exactly that. */
const FAINT = 0.22;

const still = ReduceMotion.System;
const across = Easing.bezier(0.45, 0, 0.1, 1);
const down = Easing.bezier(0.32, 0, 0.08, 1);

/**
 * The opening, played once each time the app starts (tap to skip, not shown at all when the phone
 * asks for reduced motion):
 *
 *   1. the faint logo from the splash screen melts away as three fine lines begin;
 *   2. the lines weave over and under each other and thicken into the logo in one slow turn;
 *   3. the page shows through, and the logo glides to its place on it.
 *
 * Everything runs on the UI thread, and the app keeps loading underneath the whole time, so nothing
 * waits for it. Black and white in every theme until the logo takes the colour of its place.
 */
export function BrandIntro({ onReveal, onDone }: { onReveal?: () => void; onDone: () => void }) {
  const reduce = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const stage = useRef<ComponentRef<typeof View>>(null);
  const clock = useSharedValue(0);
  const ground = useSharedValue(1);
  const moveX = useSharedValue(0);
  const moveY = useSharedValue(0);
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const leaving = useRef(false);
  const finished = useRef(false);
  const tell = useRef({ onReveal, onDone });
  useEffect(() => {
    tell.current = { onReveal, onDone };
  }, [onReveal, onDone]);

  // Hands over to the app exactly once, however the intro ends.
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setIntroPlaying(false);
    setGone(true);
    tell.current.onDone();
  }, []);

  // The page shows through and the logo sets off (a tap starts this early).
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    findLanding(stage.current, (place) => {
      if (finished.current) return;
      setOpen(true);
      setSpot(place);
      tell.current.onReveal?.();
      const melt = withTiming(0, { duration: GROUND_FADE, easing: Easing.bezier(0.3, 0, 0.3, 1), reduceMotion: still }, (complete) => {
        // Nowhere to land: the logo has faded with its ground.
        if (complete && !place) scheduleOnRN(finish);
      });
      // With a place to go, the logo is most of the way there before the words show, so it never crosses them.
      ground.value = place ? withDelay(MELT_AFTER, melt, still) : melt;
      if (!place) return;
      moveX.value = withTiming(1, { duration: INTRO_GLIDE, easing: across, reduceMotion: still });
      moveY.value = withTiming(1, { duration: INTRO_GLIDE, easing: down, reduceMotion: still }, (complete) => {
        if (complete) scheduleOnRN(finish);
      });
    });
  }, [finish, ground, moveX, moveY]);

  // Before the first paint, so the mark on the page is never seen under the moving one.
  useLayoutEffect(() => {
    setIntroPlaying(!reduce && !finished.current);
    return () => setIntroPlaying(false);
  }, [reduce]);

  useEffect(() => {
    if (reduce) {
      finish();
      return;
    }
    clock.value = withSequence(
      withTiming(INTRO_PLAY, { duration: INTRO_PLAY, easing: Easing.linear, reduceMotion: still }, (complete) => {
        if (complete) scheduleOnRN(leave);
      }),
      withTiming(WEAVE_OPEN_MS, { duration: WEAVE_OPEN_MS - INTRO_PLAY, easing: Easing.linear, reduceMotion: still }),
    );
    const safety = setTimeout(finish, SAFETY_NET);
    return () => clearTimeout(safety);
  }, [reduce, clock, leave, finish]);

  const skip = () => {
    if (leaving.current) return;
    clock.value = withTiming(WEAVE_OPEN_MS, { duration: 160, easing: Easing.out(Easing.quad), reduceMotion: still });
    leave();
  };

  // White gives way to the colour of its place in the moment the ground is halfway, where both can be seen.
  const changes = !!spot && spot.color !== BRAND_ON_GROUND;
  const white = useAnimatedStyle(() => ({ opacity: changes ? Math.min(1, Math.max(0, (ground.value - 0.42) / 0.16)) : 1 }), [changes]);
  const placed = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, Math.max(0, (ground.value - 0.42) / 0.16)) }));
  const back = useAnimatedStyle(() => ({ opacity: ground.value }));
  const faint = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - clock.value / 260) }));
  const toX = spot ? spot.x - width / 2 : 0;
  const toY = spot ? spot.y - height / 2 : 0;
  const toScale = spot ? spot.size / INTRO_MARK : 1;
  const lands = !!spot;
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: toX * moveX.value }] }), [toX]);
  const fall = useAnimatedStyle(
    () => ({ opacity: lands ? 1 : ground.value, transform: [{ translateY: toY * moveY.value }, { scale: 1 + (toScale - 1) * moveY.value }] }),
    [toY, toScale, lands],
  );

  if (gone || reduce) return null;
  return (
    <View ref={stage} collapsable={false} testID="brand-intro" pointerEvents={open ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.stage]}>
      <Animated.View testID="brand-intro-ground" style={[StyleSheet.absoluteFill, styles.ground, back]} />
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} accessibilityRole="button" accessibilityLabel="Enhakkore" accessibilityHint="Skip">
        <Animated.View style={[styles.centre, slide]}>
          <Animated.View style={fall}>
            <Animated.View style={[StyleSheet.absoluteFill, faint]}>
              <BrandMark size={INTRO_MARK} color={BRAND_ON_GROUND} opacity={FAINT} />
            </Animated.View>
            {changes ? (
              <Animated.View style={[StyleSheet.absoluteFill, placed]}>
                <BrandMark size={INTRO_MARK} color={spot.color} />
              </Animated.View>
            ) : null}
            <Animated.View style={white}>
              <WeavingMark clock={clock} size={INTRO_MARK} color={BRAND_ON_GROUND} />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { zIndex: 1000, elevation: 1000 },
  ground: { backgroundColor: BRAND_GROUND },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
