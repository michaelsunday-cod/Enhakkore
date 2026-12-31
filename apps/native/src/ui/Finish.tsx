import { pageStretch } from './PullRefresh';
import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Button } from './Button';
import { success } from './haptics';
import { Icon } from './Icon';
import { timing, useReducedMotion } from './motion';
import { Text } from './Text';
import { useTheme } from './theme';

/** The circle. The tick inside it is drawn on a 24-point grid at this size. */
const CIRCLE = 120;
const TICK = 64;
/** How far the words rise as they arrive, in points. */
const RISE = 12;

export interface FinishFact {
  label: string;
  value: string;
  /** Makes the value a button that copies it (a reference). */
  onPress?: () => void;
  hint?: string;
  testID?: string;
}

export interface FinishAction {
  label: string;
  onPress: () => void;
  testID?: string;
}

export interface FinishProps {
  /**
   * 'done': the server has confirmed it, so a green circle and a tick. 'waiting': it was
   * received, but somebody still has to answer (a review, a payment check): a grey circle
   * and a clock, never green and never a tick.
   */
  outcome: 'done' | 'waiting';
  title: string;
  /** One line under the title. */
  body?: string | null;
  /** What, when, where, the reference: read from the server's answer, never guessed. */
  facts?: FinishFact[];
  /** What is still to do or good to know (how to pay, what happens next). The screen then scrolls. */
  children?: ReactNode;
  /** The one main next step. */
  primary: FinishAction;
  /** Quieter ways on. */
  others?: FinishAction[];
  testID?: string;
}

/**
 * The end of something that matters (published, registered, sent): a full screen with a
 * large mark, what happened, the details worth keeping and one clear next step.
 *
 * Render it only once the server has answered. Small actions (joining, saving, voting,
 * liking) finish inside their own button instead.
 *
 * The circle grows, the tick draws itself, then the words and details arrive, all within
 * a second. With reduced motion everything is simply there. Screen readers hear the title
 * and the line under it.
 */
export function Finish({ outcome, title, body, facts = [], children, primary, others = [], testID = 'finish' }: FinishProps) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const done = outcome === 'done';
  const steps = t.motion.finish;
  const start = reduce ? 1 : 0;
  const circle = useSharedValue(start);
  const tick = useSharedValue(start);
  const words = useSharedValue(start);
  const rest = useSharedValue(start);

  useEffect(() => {
    if (reduce) {
      for (const v of [circle, tick, words, rest]) v.value = 1;
      return;
    }
    circle.value = withTiming(1, { ...timing.page, duration: steps.circle });
    tick.value = withDelay(steps.tickDelay, withTiming(1, { ...timing.card, duration: steps.tick }));
    words.value = withDelay(steps.wordsDelay, withTiming(1, { ...timing.page, duration: steps.arrive }));
    rest.value = withDelay(steps.factsDelay, withTiming(1, { ...timing.page, duration: steps.arrive }));
  }, [reduce, circle, tick, words, rest, steps]);

  // Once: a success tap only for a success, and the news for screen readers.
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    if (done) success();
    // Android and the web read the live region below; iPhones need to be told.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility([title, body].filter(Boolean).join('. '));
  }, [done, title, body]);

  const circleStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, circle.value * 3), transform: [{ scale: 0.4 + 0.6 * circle.value }] }));
  // A tick runs from left to right, so uncovering it that way draws it (animated SVG strokes do not work on the web).
  const tickStyle = useAnimatedStyle(() => ({ width: TICK * tick.value }));
  const wordsStyle = useAnimatedStyle(() => ({ opacity: words.value, transform: [{ translateY: RISE * (1 - words.value) }] }));
  const restStyle = useAnimatedStyle(() => ({ opacity: rest.value, transform: [{ translateY: RISE * (1 - rest.value) }] }));

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID={testID}>
      <ScrollView refreshControl={pageStretch()} contentContainerStyle={[styles.content, { paddingHorizontal: t.layout.gutter, paddingVertical: t.space[6], gap: t.space[6], maxWidth: t.layout.maxContent }]}>
        <Animated.View aria-hidden testID={`${testID}-${outcome}`} style={[styles.circle, { backgroundColor: done ? t.colors.success : t.colors.surfaceRaised }, circleStyle]}>
          {done ? (
            <View style={{ width: TICK, height: TICK }}>
              <Animated.View style={[{ height: TICK, overflow: 'hidden' }, tickStyle]}>
                <Svg width={TICK} height={TICK} viewBox="0 0 24 24" fill="none">
                  <Path d="M4.5 12.5l5 5 10-11" stroke={t.colors.onStatus} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </Animated.View>
            </View>
          ) : (
            <Icon name="clock" size={TICK - 8} color={t.colors.textMuted} />
          )}
        </Animated.View>

        <Animated.View accessibilityLiveRegion="polite" style={[{ gap: t.space[2] }, wordsStyle]}>
          <Text variant="display" center accessibilityRole="header" testID={`${testID}-title`}>
            {title}
          </Text>
          {body ? (
            <Text tone="muted" center>
              {body}
            </Text>
          ) : null}
        </Animated.View>

        {facts.length || children ? (
          <Animated.View style={[{ gap: t.space[4] }, restStyle]}>
            {facts.length ? (
              <View style={{ borderRadius: t.radius.card, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, paddingHorizontal: t.space[4] }}>
                {facts.map((fact, i) => (
                  <Fact key={fact.label} fact={fact} first={i === 0} />
                ))}
              </View>
            ) : null}
            {children}
          </Animated.View>
        ) : null}
      </ScrollView>
      <Animated.View style={[styles.actions, { gap: t.space[2], paddingHorizontal: t.layout.gutter, paddingTop: t.space[3], paddingBottom: t.space[4], maxWidth: t.layout.maxContent }, restStyle]}>
        <Button label={primary.label} size="lg" onPress={primary.onPress} testID={primary.testID ?? `${testID}-primary`} />
        {others.map((a, i) => (
          <Button key={a.label} label={a.label} variant={i === 0 ? 'secondary' : 'ghost'} onPress={a.onPress} testID={a.testID} />
        ))}
      </Animated.View>
    </SafeAreaView>
  );
}

function Fact({ fact, first }: { fact: FinishFact; first: boolean }) {
  const t = useTheme();
  const row = { flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: t.space[4], minHeight: t.touchTarget, paddingVertical: t.space[3], borderTopWidth: first ? 0 : 1, borderTopColor: t.colors.border };
  const inside = (
    <>
      <Text variant="label" tone="muted" style={{ maxWidth: '45%', lineHeight: t.type.body.lineHeight }}>
        {fact.label}
      </Text>
      <Text weight="semibold" selectable={!fact.onPress} style={{ flex: 1, textAlign: 'right' }} testID={fact.testID}>
        {fact.value}
      </Text>
      {fact.onPress ? <Icon name="copy" size={t.layout.icon.sm} color={t.colors.textMuted} style={{ marginTop: 4 }} /> : null}
    </>
  );
  return fact.onPress ? (
    <Pressable onPress={fact.onPress} accessibilityRole="button" accessibilityLabel={`${fact.label}: ${fact.value}`} accessibilityHint={fact.hint} style={row}>
      {inside}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={`${fact.label}: ${fact.value}`} style={row}>
      {inside}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', width: '100%', alignSelf: 'center' },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  actions: { width: '100%', alignSelf: 'center' },
});
