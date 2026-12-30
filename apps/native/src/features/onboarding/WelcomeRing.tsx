import { BRAND_ON_GROUND, WELCOME_FACES, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SPIN_MS, type FaceShape } from '@enhakkore/shared';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion, ZoomIn, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text, useTheme } from '@/ui';
import { useReducedMotion } from '@/ui/motion';

/** Real pictures from Enhakkore's own Mkuranga day, inside the app so the first page never waits for the network. */
const PHOTOS = {
  travelling: require('../../../assets/images/welcome-travelling.webp'),
  together: require('../../../assets/images/welcome-together.webp'),
} as const;

const COUNT = WELCOME_FACES.length;
/** One sixth of a turn between one scene and the next. */
const TURN = 360 / COUNT;
/** It comes in with a turn and a half. */
const SPIN_IN = -540;
const TURN_MS = 720;

function Face({ shapes, size }: { shapes: FaceShape[]; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 80 80">
      {shapes.map((s, i) =>
        s.k === 'circle' ? (
          <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.fill} />
        ) : s.k === 'line' ? (
          <Path key={i} d={s.d} fill="none" stroke={s.stroke} strokeWidth={2.4} strokeLinecap="round" />
        ) : (
          <Path key={i} d={s.d} fill={s.fill} />
        ),
      )}
    </Svg>
  );
}

/** One person on the ring. They travel round it but always stay upright. */
function Seat({ index, turn, open, box, badge }: { index: number; turn: SharedValue<number>; open: SharedValue<number>; box: number; badge: string }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const size = Math.round(box * 0.21);
  const mark = Math.round(size * 0.48);
  const radius = box * 0.385;
  const place = useAnimatedStyle(() => {
    const a = ((index * TURN - 90 + turn.value) * Math.PI) / 180;
    const r = radius * open.value;
    return { opacity: Math.min(1, open.value * 2), transform: [{ translateX: Math.cos(a) * r }, { translateY: Math.sin(a) * r }, { scale: 0.4 + 0.6 * open.value }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: (box - size) / 2, top: (box - size) / 2, width: size, height: size }, place]}>
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
        <Face shapes={WELCOME_FACES[index]!} size={size} />
      </View>
      <Animated.View
        key={badge}
        entering={reduce ? undefined : ZoomIn.duration(220)}
        style={{ position: 'absolute', right: -mark * 0.22, bottom: -mark * 0.12, width: mark, height: mark, borderRadius: mark / 2, backgroundColor: BRAND_ON_GROUND, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text allowFontScaling={false} style={{ fontSize: mark * 0.52, lineHeight: mark * 0.72 }}>{badge}</Text>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * What people do inside Enhakkore, as a ring of six drawn people. It spins open once, then turns
 * a step at a time through sport, going out, travel, games, study and giving back. A tap moves it
 * on and hands it over: from then on it only moves when tapped. With reduced motion it stands
 * still. The people are drawings, never real members.
 */
export function WelcomeRing({ size }: { size: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reduce = useReducedMotion();
  const [stepNo, setStepNo] = useState(0);
  const [held, setHeld] = useState(false);
  const turn = useSharedValue(reduce ? 0 : SPIN_IN);
  const open = useSharedValue(reduce ? 1 : 0);
  const scene = WELCOME_SCENES[stepNo % WELCOME_SCENES.length]!;

  useEffect(() => {
    if (reduce) {
      open.value = 1;
      turn.value = stepNo * TURN;
      return;
    }
    if (stepNo === 0) {
      open.value = withTiming(1, { duration: WELCOME_SPIN_MS * 0.6, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
      turn.value = withTiming(0, { duration: WELCOME_SPIN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
    } else {
      turn.value = withTiming(stepNo * TURN, { duration: TURN_MS, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System });
    }
  }, [stepNo, reduce, open, turn]);

  useEffect(() => {
    if (reduce || held) return;
    const next = setTimeout(() => setStepNo((n) => n + 1), WELCOME_SCENE_MS + (stepNo === 0 ? WELCOME_SPIN_MS * 0.6 : 0));
    return () => clearTimeout(next);
  }, [stepNo, reduce, held]);

  const c = theme.colors;
  const middle = Math.round(size * 0.4);
  const all = WELCOME_SCENES.map((s) => t(`onboarding.scene.${s.id}`)).join(', ');
  return (
    <View style={{ alignItems: 'center', gap: theme.space[2] }}>
      <Pressable
        testID="welcome-ring"
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${t('onboarding.ring')}: ${all}`}
        onPress={() => {
          setHeld(true);
          setStepNo((n) => n + 1);
        }}
        style={{ width: size, height: size }}
      >
        <View style={{ position: 'absolute', left: size * 0.115, top: size * 0.115, width: size * 0.77, height: size * 0.77, borderRadius: size, borderWidth: 1, borderColor: c.border }} />
        <View style={{ position: 'absolute', left: (size - middle) / 2, top: (size - middle) / 2, width: middle, height: middle, borderRadius: middle / 2, overflow: 'hidden', backgroundColor: c.surfaceRaised }}>
          <Animated.View
            key={scene.id}
            entering={reduce ? undefined : FadeIn.duration(260)}
            exiting={reduce ? undefined : FadeOut.duration(180)}
            style={{ position: 'absolute', width: middle, height: middle, alignItems: 'center', justifyContent: 'center' }}
          >
            {scene.photo ? (
              <Image source={PHOTOS[scene.photo]} style={{ width: middle, height: middle }} contentFit="cover" />
            ) : (
              <Text allowFontScaling={false} style={{ fontSize: middle * 0.46, lineHeight: middle * 0.62 }}>{scene.emoji}</Text>
            )}
          </Animated.View>
        </View>
        {WELCOME_FACES.map((_, i) => (
          <Seat key={i} index={i} turn={turn} open={open} box={size} badge={scene.badges[i]!} />
        ))}
      </Pressable>
      <Text variant="heading" center testID="welcome-scene" importantForAccessibility="no" accessibilityElementsHidden>
        {t(`onboarding.scene.${scene.id}`)}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {WELCOME_SCENES.map((s) => (
          <View key={s.id} style={{ width: s.id === scene.id ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: s.id === scene.id ? c.text : c.borderStrong }} />
        ))}
      </View>
    </View>
  );
}
