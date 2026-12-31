import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, interpolate, interpolateColor, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon, IconButton, Text, useReducedMotion, useTheme, type IconName, type Theme } from '@/ui';
import { lightTap } from '@/ui/motion';

/*
 * Cards stacked behind each other like bank cards in a wallet: the front one whole, the
 * others showing their title strip above it. Moving on slides the front card clear of the
 * stack and tucks it in at the back, so nothing pops or changes size on the way.
 */

/** The colours on a card: its words, its quieter words and lines on it. */
export interface CardInk {
  ground: string;
  words: string;
  quiet: string;
  line: string;
}

export interface StackCard {
  key: string;
  icon: IconName;
  title: string;
  /** What a screen reader hears after the title. */
  summary: string;
  /** Opens the card's own screen. */
  onPress: () => void;
  render: (ink: CardInk) => ReactNode;
}

const HEIGHT = 184;
/** How much of each card shows above the one in front. */
const PEEK = 34;
const GAP = 12;
/** Each step back is this much narrower. */
const STEP = 0.035;
/** Shades from front to back, as a share of the way from the card's ground to its words. All keep the words readable. */
const SHADES = [0, 0.16, 0.28, 0.38];
/** Mixed evenly: the default mixing makes every shade much lighter, too light for the words on it. */
const PLAIN = { gamma: 1 };
const SETTLE = { stiffness: 240, damping: 27, mass: 1 } as const;
const FADE = { duration: 200, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never } as const;
/** A swipe this long, or this fast, sends the front card to the back. */
const FAR = 60;
const FAST = 500;

/** The colour of a card standing `at` cards back. */
export function shadeAt(at: number, ground: string, words: string): string {
  'worklet';
  return interpolateColor(interpolate(at, [0, 1, 2, 3], SHADES, 'clamp'), [0, 1], [ground, words], 'RGB', PLAIN) as string;
}

/** How many cards back card `i` stands when the stack has moved on by `progress` cards. */
export function depthOf(i: number, progress: number, count: number): number {
  'worklet';
  return (((i - progress) % count) + count) % count;
}

/** The shorter way round from one card to another: forwards (+) or backwards (-). */
export function stepsTo(from: number, to: number, count: number): number {
  const ahead = (((to - from) % count) + count) % count;
  return ahead > count / 2 ? ahead - count : ahead;
}

export function inkFor(t: Theme): CardInk {
  const ground = t.colors.surfaceInverse;
  const words = t.colors.textInverse;
  const mix = (share: number) => interpolateColor(share, [0, 1], [ground, words], 'RGB', PLAIN) as string;
  return { ground, words, quiet: mix(0.72), line: mix(0.3) };
}

export function CardStack({ cards, testID = 'card-stack' }: { cards: StackCard[]; testID?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const reduce = useReducedMotion();
  const { width: screen, fontScale } = useWindowDimensions();
  const count = cards.length;
  // Bigger text needs a taller card; the words stop growing at the same point.
  const tall = Math.round(HEIGHT * Math.min(1.3, Math.max(1, fontScale)));
  const stacked = tall + (count - 1) * PEEK;
  const listed = count * tall + (count - 1) * GAP;

  const [front, setFront] = useState(0);
  const [open, setOpen] = useState(false);
  /** The number of cards moved on since the start; the front card is this, counted round. */
  const target = useRef(0);
  const progress = useSharedValue(0);
  const from = useSharedValue(0);
  const spread = useSharedValue(0);
  const shown = useSharedValue(1);
  const width = useSharedValue(screen);
  /** How far, and to which side, the front card travels to be clear of the others. */
  const awayX = useSharedValue(-screen);
  // On the web a press still follows a swipe; this keeps the swipe from opening the card.
  const swiped = useRef(false);

  const settle = useCallback(() => {
    if (reduce) {
      progress.value = target.current;
      shown.value = 0;
      shown.value = withTiming(1, FADE);
    } else progress.value = withSpring(target.current, SETTLE);
  }, [progress, reduce, shown]);

  const turn = useCallback((steps: number) => {
    if (!steps) return;
    target.current += steps;
    setFront(((target.current % count) + count) % count);
    lightTap();
    settle();
  }, [count, settle]);

  const press = (steps: number) => {
    awayX.value = -(width.value + 24);
    turn(steps);
  };

  const showAll = (on: boolean) => {
    setOpen(on);
    if (reduce) {
      spread.value = on ? 1 : 0;
      shown.value = 0;
      shown.value = withTiming(1, FADE);
    } else spread.value = withSpring(on ? 1 : 0, SETTLE);
  };

  const mark = useCallback((on: boolean) => {
    if (on) swiped.current = true;
    else setTimeout(() => { swiped.current = false; }, 60);
  }, []);
  // A swipe that was not far enough: the card comes back.
  const back = useCallback(() => {
    if (!reduce) progress.value = withSpring(target.current, SETTLE);
  }, [progress, reduce]);

  const pan = usePanGesture({
    testID: `${testID}-pan`,
    enabled: !open && count > 1,
    // Sideways turns the cards; up and down stay the page's own scroll and pull to refresh.
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(mark, true);
      if (reduce) return;
      cancelAnimation(progress);
      from.value = Math.round(progress.value);
      awayX.value = e.translationX < 0 ? -(width.value + 24) : width.value + 24;
    },
    onUpdate: (e) => {
      'worklet';
      if (reduce) return;
      const moved = e.translationX;
      const clear = width.value + 24;
      awayX.value = moved < 0 ? -clear : clear;
      // The card stays under the finger.
      progress.value = from.value + Math.asin(Math.min(1, Math.abs(moved) / clear)) / Math.PI;
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.canceled) return;
      const moved = e.translationX;
      const speed = e.velocityX;
      const flung = Math.abs(speed) > FAST && speed * moved > 0;
      if (Math.abs(moved) > FAR || flung) scheduleOnRN(turn, 1);
      else scheduleOnRN(back);
    },
    onFinalize: (e) => {
      'worklet';
      scheduleOnRN(mark, false);
      if (e.canceled) scheduleOnRN(back);
    },
  });

  const box = useAnimatedStyle(() => ({ height: interpolate(spread.value, [0, 1], [stacked, listed]), opacity: shown.value }), [stacked, listed]);

  return (
    <View testID={testID} style={{ gap: t.space[2] }}>
      <GestureDetector gesture={pan}>
        <Animated.View collapsable={false} onLayout={(e: LayoutChangeEvent) => { width.value = e.nativeEvent.layout.width || screen; }} style={box}>
          {cards.map((card, i) => (
            <OneCard
              key={card.key}
              card={card}
              index={i}
              count={count}
              tall={tall}
              isFront={i === front}
              open={open}
              progress={progress}
              spread={spread}
              awayX={awayX}
              onPress={() => {
                if (swiped.current) return;
                if (open || i === front) card.onPress();
                else press(stepsTo(front, i, count));
              }}
            />
          ))}
        </Animated.View>
      </GestureDetector>
      {count > 1 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: 48 }}>
          <View style={{ flex: 1, minWidth: 0 }} accessibilityLiveRegion="polite">
            {open ? null : (
              <>
                <Text weight="semibold" numberOfLines={1} testID={`${testID}-name`}>{cards[front]!.title}</Text>
                <Text variant="caption" tone="muted" testID={`${testID}-at`}>{tr('me.cards.at', { at: front + 1, all: count })}</Text>
              </>
            )}
          </View>
          <Pressable onPress={() => showAll(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={`${testID}-all`} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: t.space[2] }}>
            <Text weight="semibold" style={{ textDecorationLine: 'underline' }}>{tr(open ? 'me.cards.fewer' : 'me.cards.all')}</Text>
          </Pressable>
          {open ? null : (
            <>
              <IconButton icon="chevron-left" label={tr('me.cards.previous')} variant="filled" onPress={() => press(-1)} testID={`${testID}-previous`} />
              <IconButton icon="chevron-right" label={tr('me.cards.next')} variant="filled" onPress={() => press(1)} testID={`${testID}-next`} />
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

function OneCard({ card, index, count, tall, isFront, open, progress, spread, awayX, onPress }: {
  card: StackCard;
  index: number;
  count: number;
  tall: number;
  isFront: boolean;
  open: boolean;
  progress: SharedValue<number>;
  spread: SharedValue<number>;
  awayX: SharedValue<number>;
  onPress: () => void;
}) {
  const t = useTheme();
  const ink = inkFor(t);
  const { ground, words, line } = ink;
  const last = count - 1;

  // Where it stands, without a colour: moved on the screen thread.
  const place = useAnimatedStyle(() => {
    const depth = depthOf(index, progress.value, count);
    // Between the back and the front it is on its way round: 0 at the front, 1 at the back.
    const round = depth > last ? count - depth : 0;
    const at = depth > last ? round * last : depth;
    const out = Math.sin(Math.PI * round);
    const together = 1 - spread.value;
    return {
      // It goes behind the others only while it is clear of them.
      zIndex: depth > last ? (round < 0.5 ? count + 1 : 0) : count - Math.ceil(depth),
      transform: [
        { translateX: out * awayX.value * together },
        { translateY: (last - at) * PEEK * together + index * (tall + GAP) * spread.value },
        { scale: 1 - at * STEP * together },
      ],
    };
  }, [index, count, last, tall]);

  const shade = useAnimatedStyle(() => {
    const depth = depthOf(index, progress.value, count);
    const at = (depth > last ? (count - depth) * last : depth) * (1 - spread.value);
    return { backgroundColor: shadeAt(at, ground, words) };
  }, [index, count, last, ground, words]);

  const whole = isFront || open;
  return (
    <Animated.View style={[styles.card, { height: tall, borderColor: line, borderRadius: t.radius.card }, shade, place]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={whole ? `${card.title}. ${card.summary}` : card.title}
        testID={`card-${card.key}`}
        style={({ pressed }) => ({ flex: 1, paddingHorizontal: t.space[4], paddingBottom: t.space[4], opacity: pressed ? 0.8 : 1 })}
      >
        <View style={{ height: PEEK, flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <Icon name={card.icon} size={18} color={words} />
          <Text variant="label" weight="semibold" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, color: words }}>{card.title}</Text>
        </View>
        <View aria-hidden={!whole} testID={`card-${card.key}-body`} style={{ flex: 1, paddingTop: t.space[1] }}>
          {card.render(ink)}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 0, right: 0, top: 0, borderWidth: 1, overflow: 'hidden', transformOrigin: '50% 0%' },
});
