import { WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SEATS, WELCOME_SPIN_MS, type WelcomeSceneId } from '@enhakkore/shared';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeInDown, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Text, useTheme } from '@/ui';
import { useReducedMotion } from '@/ui/motion';

/** Inside the app, so the first page never waits for the network. */
const PICTURES: Record<WelcomeSceneId, { round: number; wash: number }> = {
  meet: { round: require('../../../assets/images/welcome/meet.webp'), wash: require('../../../assets/images/welcome/meet-wash.webp') },
  play: { round: require('../../../assets/images/welcome/play.webp'), wash: require('../../../assets/images/welcome/play-wash.webp') },
  travel: { round: require('../../../assets/images/welcome/travel.webp'), wash: require('../../../assets/images/welcome/travel-wash.webp') },
  culture: { round: require('../../../assets/images/welcome/culture.webp'), wash: require('../../../assets/images/welcome/culture-wash.webp') },
  goingOut: { round: require('../../../assets/images/welcome/goingOut.webp'), wash: require('../../../assets/images/welcome/goingOut-wash.webp') },
  giving: { round: require('../../../assets/images/welcome/giving.webp'), wash: require('../../../assets/images/welcome/giving-wash.webp') },
};

const COUNT = WELCOME_SCENES.length;
/** Pictures are drawn at the size of the middle place and shrunk for the others, so they stay sharp when they get there. */
const FULL = WELCOME_SEATS[0].size;
/** How far the closed stack is turned before it spins open. */
const SPIN_IN = -300;
const MOVE_MS = 800;
const FADE_MS = 900;
/** One slow rise and fall of the bubbles, once for each picture. */
const FLOAT_MS = WELCOME_SCENE_MS;

export interface WelcomeStep {
  step: number;
  next: () => void;
}

/**
 * Which picture is in the middle. It moves on by itself; a tap moves it on and hands it over, so from
 * then on it only moves when tapped. With reduced motion it stands still until tapped.
 */
export function useWelcomeSteps(): WelcomeStep {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (reduce || held) return;
    const next = setTimeout(() => setStep((n) => n + 1), WELCOME_SCENE_MS + (step === 0 ? WELCOME_SPIN_MS * 0.6 : 0));
    return () => clearTimeout(next);
  }, [step, reduce, held]);
  return {
    step,
    next: () => {
      setHeld(true);
      setStep((n) => n + 1);
    },
  };
}

function Wash({ source, on }: { source: number; on: boolean }) {
  const reduce = useReducedMotion();
  const shown = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    shown.value = reduce ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: FADE_MS });
  }, [on, reduce, shown]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, fade]}>
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" />
    </Animated.View>
  );
}

/** The day of the middle picture, blurred, fading into the next one. It fills its parent. */
export function WelcomeGround({ step }: { step: number }) {
  return (
    <View aria-hidden style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      {WELCOME_SCENES.map((s, i) => (
        <Wash key={s.id} source={PICTURES[s.id].wash} on={i === step % COUNT} />
      ))}
    </View>
  );
}

/** One picture. It travels from place to place and grows in the middle, and always stays upright. */
function Seat({ source, index, place, box, spin, float }: { source: number; index: number; place: number; box: number; spin: SharedValue<number>; float: SharedValue<number> }) {
  const reduce = useReducedMotion();
  const seat = WELCOME_SEATS[place]!;
  const full = box * FULL;
  const x = useSharedValue<number>(seat.x);
  const y = useSharedValue<number>(seat.y);
  const scale = useSharedValue(seat.size / FULL);
  useEffect(() => {
    const go = (to: number) => (reduce ? to : withTiming(to, { duration: MOVE_MS, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System }));
    x.value = go(seat.x);
    y.value = go(seat.y);
    scale.value = go(seat.size / FULL);
  }, [seat, reduce, x, y, scale]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * box - full / 2 }, { translateY: y.value * box - full / 2 }, { scale: scale.value }] }));
  const upright = useAnimatedStyle(() => ({ transform: [{ rotate: `${-spin.value}deg` }, { translateY: Math.sin((float.value + index / COUNT) * 2 * Math.PI) * full * 0.02 }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: full, height: full, zIndex: place === 0 ? 2 : 1 }, moved]}>
      <Animated.View style={[{ flex: 1 }, upright]}>
        {/* The glass, the light on it and the softened faces are in the picture itself. */}
        <Image source={source} style={{ flex: 1 }} contentFit="cover" />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The stack: six soft glass bubbles with real days out in them, a big one in the middle. It spins open once, then
 * each picture takes its turn in the middle, and the words under it say what it shows.
 */
export function WelcomeRing({ size, step, next }: WelcomeStep & { size: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduce = useReducedMotion();
  const spin = useSharedValue(reduce ? 0 : SPIN_IN);
  const open = useSharedValue(reduce ? 1 : 0);
  const float = useSharedValue(0);
  const scene = WELCOME_SCENES[step % COUNT]!;

  useEffect(() => {
    open.value = reduce ? 1 : withTiming(1, { duration: WELCOME_SPIN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
    spin.value = reduce ? 0 : withTiming(0, { duration: WELCOME_SPIN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [reduce, open, spin]);
  useEffect(() => {
    float.value = 0;
    if (!reduce) float.value = withTiming(1, { duration: FLOAT_MS, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System });
    return () => cancelAnimation(float);
  }, [step, reduce, float]);
  const cluster = useAnimatedStyle(() => ({ opacity: Math.min(1, open.value * 2), transform: [{ rotate: `${spin.value}deg` }, { scale: 0.3 + 0.7 * open.value }] }));

  const all = WELCOME_SCENES.map((s) => t(`onboarding.scene.${s.id}`)).join(', ');
  return (
    <View style={{ alignItems: 'center', gap: theme.space[3], width: '100%' }}>
      <Pressable testID="welcome-ring" accessible accessibilityRole="button" accessibilityLabel={`${t('onboarding.ring')}: ${all}`} onPress={next} style={{ width: size, height: size }}>
        <Animated.View style={[{ width: size, height: size }, cluster]}>
          {WELCOME_SCENES.map((s, i) => (
            <Seat key={s.id} index={i} float={float} source={PICTURES[s.id].round} place={(((i - step) % COUNT) + COUNT) % COUNT} box={size} spin={spin} />
          ))}
        </Animated.View>
      </Pressable>
      <Animated.View key={scene.id} entering={reduce ? undefined : FadeInDown.duration(380)} style={{ alignItems: 'center', gap: theme.space[1] }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text variant="title" center testID="welcome-scene">
          {t(`onboarding.scene.${scene.id}`)}
        </Text>
        <Text center testID="welcome-words">
          {t(`onboarding.sceneText.${scene.id}`)}
        </Text>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 6 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {WELCOME_SCENES.map((s) => (
          <View key={s.id} style={{ width: s.id === scene.id ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: s.id === scene.id ? theme.colors.text : theme.colors.borderStrong }} />
        ))}
      </View>
    </View>
  );
}
