import { fonts } from '@enhakkore/design-tokens';
import { BRAND_GROUND, BRAND_ON_GROUND } from '@enhakkore/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BrandMark, GatheringMark, easeOut, step } from './Logo';
import { timing, useReducedMotion } from './motion';

/** On-screen size of the mark: the same as on the native splash, so the hand-over is seamless. */
export const INTRO_MARK = 125;
/** How long the intro plays before the stage fades into the app (milliseconds); the fade adds 150. */
export const INTRO_PLAY = 1000;
/** The app is never kept behind the intro longer than this, even if an animation never reports back. */
const SAFETY_NET = INTRO_PLAY + 1600;
const LETTERS = 'Enhakkore'.split('');
/** How strongly the splash screen shows the mark: the opening starts from exactly that. */
const FAINT = 0.22;

/**
 * The opening animation, played once each time the app starts (1.15 s, tap to
 * skip, not shown at all when the phone asks for reduced motion):
 *
 *   1. the faint mark from the splash screen is already there;
 *   2. the shade tree opens from the ground up;
 *   3. two people walk in from the sides, and the third hops up under it;
 *   4. the name rises, letter by letter;
 *   5. the mark lifts and the whole stage fades into the app.
 *
 * Everything runs on the UI thread from one clock, and the app keeps loading
 * underneath the whole time, so nothing waits for it. Black and white in every theme.
 */
export function BrandIntro({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const clock = useSharedValue(0);
  const exit = useSharedValue(0);
  const [gone, setGone] = useState(false);
  const leaving = useRef(false);
  const finished = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // Hands over to the app exactly once, however the intro ends.
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setGone(true);
    done.current();
  }, []);

  // The stage fades away (a tap starts this early).
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    exit.value = withTiming(1, timing.exit, (complete) => {
      if (complete) scheduleOnRN(finish);
    });
  }, [exit, finish]);

  useEffect(() => {
    if (reduce) {
      finish();
      return;
    }
    clock.value = withTiming(INTRO_PLAY, { duration: INTRO_PLAY, easing: Easing.linear, reduceMotion: ReduceMotion.System }, (complete) => {
      if (complete) scheduleOnRN(leave);
    });
    const safety = setTimeout(finish, SAFETY_NET);
    return () => clearTimeout(safety);
  }, [reduce, clock, leave, finish]);

  const stage = useAnimatedStyle(() => ({ opacity: 1 - exit.value }));
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.08 * exit.value }] }));

  if (gone || reduce) return null;
  return (
    <Animated.View testID="brand-intro" style={[StyleSheet.absoluteFill, styles.stage, stage]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={leave} accessibilityRole="button" accessibilityLabel="Enhakkore" accessibilityHint="Skip">
        <View style={styles.centre}>
          <Animated.View style={lift}>
            {/* The faint mark left by the splash screen, then the real one gathering over it. */}
            <View style={StyleSheet.absoluteFill}>
              <BrandMark size={INTRO_MARK} color={BRAND_ON_GROUND} opacity={FAINT} />
            </View>
            <GatheringMark clock={clock} size={INTRO_MARK} />
          </Animated.View>
          <View style={styles.word} pointerEvents="none">
            {LETTERS.map((ch, i) => (
              <Letter key={i} clock={clock} index={i}>
                {ch}
              </Letter>
            ))}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** One letter of the name, rising into place a moment after the one before it. */
function Letter({ clock, index, children }: { clock: SharedValue<number>; index: number; children: string }) {
  const rise = useAnimatedStyle(() => {
    const p = easeOut(step(clock.value, 480 + index * 26, 200));
    return { opacity: p, transform: [{ translateY: 12 * (1 - p) }] };
  });
  return (
    <Animated.Text allowFontScaling={false} style={[styles.letter, rise]}>
      {children}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  stage: { zIndex: 1000, elevation: 1000, backgroundColor: BRAND_GROUND },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // Sits below the mark without moving it off-centre (the splash has the mark dead centre).
  word: { position: 'absolute', top: '50%', marginTop: INTRO_MARK / 2 + 14, flexDirection: 'row' },
  letter: { fontFamily: fonts.wordmark, fontSize: 32, letterSpacing: 32 * -0.025, color: BRAND_ON_GROUND },
});
