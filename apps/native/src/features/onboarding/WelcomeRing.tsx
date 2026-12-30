import { BRAND_GROUND, BRAND_ON_GROUND, WELCOME_REST_MS, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SEATS, WELCOME_SPIN_MS, WELCOME_ZOOM, welcomeTurn, type WelcomeSceneId } from '@enhakkore/shared';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { Text, useTheme } from '@/ui';
import { GradientFill } from '@/ui/ImageScrim';
import { useReducedMotion } from '@/ui/motion';

/** Inside the app, so the first page never waits for the network. */
const PICTURES: Record<WelcomeSceneId, number> = {
  meet: require('../../../assets/images/welcome/meet.webp'),
  travel: require('../../../assets/images/welcome/travel.webp'),
  giving: require('../../../assets/images/welcome/giving.webp'),
  goingOut: require('../../../assets/images/welcome/goingOut.webp'),
  community: require('../../../assets/images/welcome/community.webp'),
};
const GROUND = require('../../../assets/images/welcome/ground.webp');

const COUNT = WELCOME_SCENES.length;
/** Bubbles are drawn at their forward size and shrunk at rest, so they stay smooth when they come forward. */
const FULL = WELCOME_ZOOM.size;
/** How far the closed stack is turned before it spins open. */
const SPIN_IN = -300;
const MOVE_MS = 900;
/** One slow rise and fall of the bubbles, once for each turn. */
const FLOAT_MS = WELCOME_SCENE_MS;

export interface WelcomeStep {
  step: number;
  next: () => void;
}

/**
 * Whose turn it is. Bubbles come forward one after another by themselves; a tap brings the next one
 * forward and hands it over, so from then on they only move when tapped. With reduced motion the
 * first is forward and it stands still until tapped.
 */
export function useWelcomeSteps(): WelcomeStep {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (reduce || held) return;
    const next = setTimeout(() => setStep((n) => n + 1), welcomeTurn(step).zoomed ? WELCOME_SCENE_MS : step === 0 ? WELCOME_SPIN_MS + 300 : WELCOME_REST_MS);
    return () => clearTimeout(next);
  }, [step, reduce, held]);
  const shown = reduce && step === 0 ? 1 : step;
  return {
    step: shown,
    next: () => {
      setHeld(true);
      setStep(welcomeTurn(shown).zoomed ? shown + 2 : shown + 1);
    },
  };
}

/** One blurred day out behind everything, the same for every bubble. It fills its parent. */
export function WelcomeGround() {
  return (
    <View aria-hidden style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <Image source={GROUND} style={StyleSheet.absoluteFill} contentFit="cover" />
    </View>
  );
}

/** One bubble. It keeps its own place, comes forward on its turn with its words, and goes back. */
function Bubble({ index, mine, zoomed, box, spin, float }: { index: number; mine: boolean; zoomed: boolean; box: number; spin: SharedValue<number>; float: SharedValue<number> }) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const scene = WELCOME_SCENES[index]!;
  const seat = WELCOME_SEATS[scene.id];
  const forward = mine && zoomed;
  const full = box * FULL;
  const near = useSharedValue(forward ? 1 : 0);
  const words = useSharedValue(forward ? 1 : 0);
  const clear = useSharedValue(1);
  useEffect(() => {
    const go = (to: number, duration: number) => (reduce ? to : withTiming(to, { duration, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System }));
    near.value = go(forward ? 1 : 0, MOVE_MS);
    words.value = forward && !reduce ? withDelay(MOVE_MS * 0.55, withTiming(1, { duration: 400 })) : go(forward ? 1 : 0, 220);
    clear.value = go(zoomed && !mine ? 0.45 : 1, 600);
  }, [forward, zoomed, mine, reduce, near, words, clear]);
  const moved = useAnimatedStyle(() => {
    const at = (rest: number, front: number) => rest + (front - rest) * near.value;
    return { opacity: clear.value, transform: [{ translateX: at(seat.x, WELCOME_ZOOM.x) * box - full / 2 }, { translateY: at(seat.y, WELCOME_ZOOM.y) * box - full / 2 }, { scale: at(seat.size, WELCOME_ZOOM.size) / FULL }] };
  });
  const upright = useAnimatedStyle(() => ({ transform: [{ rotate: `${-spin.value}deg` }, { translateY: Math.sin((float.value + index / COUNT) * 2 * Math.PI) * full * 0.02 }] }));
  const said = useAnimatedStyle(() => ({ opacity: words.value }));
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: full, height: full, zIndex: mine ? 2 : 1 }, moved]}>
      <Animated.View style={[{ flex: 1 }, upright]}>
        {/* The glass, the light on it and the softened faces are in the picture itself. */}
        <Image source={PICTURES[scene.id]} style={{ flex: 1 }} contentFit="cover" />
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: full / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: full * 0.14, paddingBottom: full * 0.14 }, said]}>
          <GradientFill stops={[{ offset: 0.38, color: BRAND_GROUND, opacity: 0 }, { offset: 0.72, color: BRAND_GROUND, opacity: 0.78 }]} />
          <Text variant="heading" center style={{ color: BRAND_ON_GROUND }} testID={forward ? 'welcome-scene' : undefined}>
            {t(`onboarding.scene.${scene.id}`)}
          </Text>
          <Text variant="label" center style={{ color: BRAND_ON_GROUND }} testID={forward ? 'welcome-words' : undefined}>
            {t(`onboarding.sceneText.${scene.id}`)}
          </Text>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Five soft glass bubbles, each with its own day out, always in the same places. In turn each comes
 * forward, says on the glass what it shows, and goes back before the next one.
 */
export function WelcomeRing({ size, step, next }: WelcomeStep & { size: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduce = useReducedMotion();
  const spin = useSharedValue(reduce ? 0 : SPIN_IN);
  const open = useSharedValue(reduce ? 1 : 0);
  const float = useSharedValue(0);
  const turn = welcomeTurn(step);

  useEffect(() => {
    open.value = reduce ? 1 : withTiming(1, { duration: WELCOME_SPIN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
    spin.value = reduce ? 0 : withTiming(0, { duration: WELCOME_SPIN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [reduce, open, spin]);
  useEffect(() => {
    float.value = 0;
    if (!reduce) float.value = withTiming(1, { duration: FLOAT_MS, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System });
    return () => cancelAnimation(float);
  }, [turn.index, reduce, float]);
  const cluster = useAnimatedStyle(() => ({ opacity: Math.min(1, open.value * 2), transform: [{ rotate: `${spin.value}deg` }, { scale: 0.3 + 0.7 * open.value }] }));

  const all = WELCOME_SCENES.map((s) => t(`onboarding.scene.${s.id}`)).join(', ');
  return (
    <View style={{ alignItems: 'center', gap: theme.space[4], width: '100%' }}>
      <Pressable testID="welcome-ring" accessible accessibilityRole="button" accessibilityLabel={`${t('onboarding.ring')}: ${all}`} onPress={next} style={{ width: size, height: size }}>
        <Animated.View style={[{ width: size, height: size }, cluster]}>
          {WELCOME_SCENES.map((s, i) => (
            <Bubble key={s.id} index={i} mine={i === turn.index} zoomed={turn.zoomed} box={size} spin={spin} float={float} />
          ))}
        </Animated.View>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 6 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {WELCOME_SCENES.map((s, i) => (
          <View key={s.id} style={{ width: i === turn.index ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === turn.index ? theme.colors.text : theme.colors.borderStrong }} />
        ))}
      </View>
    </View>
  );
}
