import { rubberBand } from '@enhakkore/design-tokens/redesign';
import { WEAVE_REST_MS } from '@enhakkore/shared';
import { cloneElement, isValidElement, useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { Platform, RefreshControl, StyleSheet, View, type LayoutChangeEvent, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, useNativeGesture, usePanGesture } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, cancelAnimation, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useScrollOffset, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { selection } from './haptics';
import { WeaveSpinner } from './Loader';
import { useTheme } from './theme';

/** The logo's size as the page is pulled down. */
const SIZE = 28;
const IOS_ROOM = 60;
/** Pulled this far, letting go reloads. */
export const PULL_FAR = 72;
/** The gap that stays open, with the logo circling in it, while the page reloads. */
export const PULL_REST = 60;
/** Even an instant reload shows for this long, so it never just flickers. */
export const PULL_LEAST = 700;
/** How far the ends of a page can ever stretch. */
const STRETCH = { top: 300, bottom: 170 };
/** The most a page thrown against its end carries past it. */
const BUMP = 30;

const BACK = { stiffness: 210, damping: 26, mass: 1, reduceMotion: ReduceMotion.System } as const;

export interface PullRefreshProps extends Omit<RefreshControlProps, 'children'> {
  children?: ReactNode;
}

/**
 * The ends of a page: `<ScrollView refreshControl={<PullRefresh {...pull} />}>`.
 *
 * The page itself follows the finger past its top and bottom, more and more stiffly, and springs
 * back. Pulled far enough from the top, it reloads: the logo circles in the gap above the page,
 * and the page closes over it when it is done. There is no disc over the page as in a browser.
 * iPhones do the stretching themselves, so there only the logo is ours; elsewhere all of it is.
 *
 * A page that has nothing to reload only stretches and springs back (pageStretch).
 */
export function PullRefresh(props: PullRefreshProps) {
  return Platform.OS === 'ios' ? <Iphone {...props} /> : <Elastic {...props} />;
}

/** For a page with nothing to reload: `refreshControl={pageStretch()}`. iPhones stretch by themselves. */
export function pageStretch(): ReactElement<PullRefreshProps> | undefined {
  return Platform.OS === 'ios' ? undefined : <PullRefresh refreshing={false} />;
}

function useInk({ tintColor, colors }: PullRefreshProps): string {
  const t = useTheme();
  return (tintColor ?? colors?.[0] ?? t.colors.text) as string;
}

function Iphone({ tintColor, colors, progressBackgroundColor: _disc, style: _style, children: _children, ...rest }: PullRefreshProps) {
  const ink = useInk({ tintColor, colors, refreshing: rest.refreshing });
  if (!rest.onRefresh) return null;
  return (
    <>
      <RefreshControl {...rest} tintColor="transparent" />
      {/* No height of its own, so the page is not made longer. */}
      <View pointerEvents="none" collapsable={false} style={styles.above} accessibilityElementsHidden>
        <View collapsable={false} style={styles.room}>
          <WeaveSpinner size={SIZE} color={ink} running={!!rest.refreshing} />
        </View>
      </View>
    </>
  );
}

type Scroller = ReactElement<{
  ref?: Ref<unknown>;
  overScrollMode?: string;
  onLayout?: (e: LayoutChangeEvent) => void;
  children?: ReactNode;
}>;
type Inner = ReactElement<{ onLayout?: (e: LayoutChangeEvent) => void }>;

/** React Native hands the scroll view over as this control's child, and gives it the page's place on the screen. */
function Elastic(props: PullRefreshProps) {
  const { refreshing, onRefresh, style, children, enabled = true, progressViewOffset = 0 } = props;
  const ink = useInk(props);
  const list = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(list);
  const box = useSharedValue(0);
  const inner = useSharedValue(0);
  /** How far the finger has gone past an end: down from the top is more than 0, up from the bottom less. */
  const past = useSharedValue(0);
  const last = useSharedValue(0);
  /** How far the page itself has moved. */
  const shift = useSharedValue(0);
  const touching = useSharedValue(false);
  const letGo = useSharedValue(0);
  const busy = useSharedValue(false);
  const ready = useSharedValue(false);
  const canReload = !!onRefresh && enabled;

  // Reloading begins with the member's pull and ends when the page says so, but never at once.
  const [held, setHeld] = useState(false);
  const since = useRef(0);
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const start = useCallback(() => {
    since.current = Date.now();
    setHeld(true);
    latest.current?.();
  }, []);
  useEffect(() => {
    if (!held || refreshing) return;
    const id = setTimeout(() => setHeld(false), Math.max(0, PULL_LEAST - (Date.now() - since.current)));
    return () => clearTimeout(id);
  }, [held, refreshing]);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !held) {
      // The threads weave back into the logo as the page closes over it.
      busy.value = false;
      shift.value = withTiming(0, { duration: WEAVE_REST_MS * 0.8, reduceMotion: ReduceMotion.System });
    }
    was.current = held;
  }, [held, busy, shift]);

  const native = useNativeGesture({ disableReanimated: true });
  const pan = usePanGesture({
    testID: 'pull',
    enabled,
    simultaneousWith: native,
    activeOffsetY: [-10, 10],
    failOffsetX: [-16, 16],
    onBegin: () => {
      'worklet';
      touching.value = true;
      last.value = 0;
      if (busy.value) return;
      // Caught on its way back: it carries on from where it is.
      cancelAnimation(shift);
    },
    onUpdate: (e) => {
      'worklet';
      const moved = e.translationY - last.value;
      last.value = e.translationY;
      if (busy.value) return;
      const end = Math.max(0, inner.value - box.value);
      if (past.value > 0 || (past.value === 0 && moved > 0 && offset.value <= 0.5)) {
        past.value = Math.max(0, past.value + moved);
        // The list stays where it is while the page is away from its end.
        if (past.value > 0) scrollTo(list, 0, 0, false);
      } else if (past.value < 0 || (moved < 0 && offset.value >= end - 0.5)) {
        past.value = Math.min(0, past.value + moved);
        if (past.value < 0) scrollTo(list, 0, end, false);
      }
      shift.value = rubberBand(past.value, past.value > 0 ? STRETCH.top : STRETCH.bottom);
      const far = canReload && shift.value >= PULL_FAR;
      if (far !== ready.value) {
        ready.value = far;
        if (far) scheduleOnRN(selection);
      }
    },
    onFinalize: () => {
      'worklet';
      touching.value = false;
      letGo.value = Date.now();
      past.value = 0;
      if (busy.value) return;
      if (ready.value) {
        ready.value = false;
        busy.value = true;
        shift.value = withSpring(PULL_REST, BACK);
        scheduleOnRN(start);
      } else {
        shift.value = withSpring(0, BACK);
      }
    },
  });

  // A page thrown against its end goes a little past it, by how fast it came, and settles.
  useAnimatedReaction(
    () => offset.value,
    (now, before) => {
      if (before === null || touching.value || busy.value || now === before) return;
      const end = Math.max(0, inner.value - box.value);
      const speed = Math.abs(now - before);
      const top = now <= 0.5 && before > 0.5;
      const bottom = end > 0 && now >= end - 0.5 && before < end - 0.5;
      // A jump the app made itself is not a throw.
      if ((!top && !bottom) || speed < 6 || speed > 400 || Date.now() - letGo.value > 3000) return;
      letGo.value = 0;
      const far = Math.min(BUMP, speed * 0.6) * (top ? 1 : -1);
      shift.value = withSequence(withTiming(far, { duration: 90, reduceMotion: ReduceMotion.System }), withSpring(0, BACK));
    },
  );

  const page = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  const mark = useAnimatedStyle(() => {
    const open = Math.max(0, shift.value);
    const near = Math.min(1, Math.max(0, (open - 14) / (PULL_REST - 14)));
    return { opacity: near, transform: [{ translateY: open / 2 - SIZE / 2 }, { rotate: `${busy.value ? 0 : (near - 1) * 120}deg` }] };
  });

  // The list's own ref, sizes and settings stay as they are; ours are added.
  const child = isValidElement(children) ? (children as Scroller) : null;
  const own = useRef<Ref<unknown> | undefined>(undefined);
  own.current = child?.props.ref;
  const attach = useCallback(
    (node: unknown) => {
      list(node as never);
      const ref = own.current;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as { current: unknown }).current = node;
    },
    [list],
  );
  let scroller: ReactNode = children;
  if (child) {
    const content = isValidElement(child.props.children) ? (child.props.children as Inner) : null;
    scroller = cloneElement(
      child,
      {
        ref: attach,
        // The phone's own stretch or glow would come on top of ours.
        overScrollMode: 'never',
        onLayout: (e: LayoutChangeEvent) => {
          box.value = e.nativeEvent.layout.height;
          child.props.onLayout?.(e);
        },
      },
      content
        ? cloneElement(content, {
            onLayout: (e: LayoutChangeEvent) => {
              inner.value = e.nativeEvent.layout.height;
              content.props.onLayout?.(e);
            },
          })
        : child.props.children,
    );
  }

  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View style={[StyleSheet.flatten(style as StyleProp<ViewStyle>), styles.clip]} collapsable={false}>
        {canReload ? (
          <Animated.View testID="pull-refresh-logo" pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[styles.mark, { top: progressViewOffset }, mark]}>
            <WeaveSpinner size={SIZE} color={ink} running={held} />
          </Animated.View>
        ) : null}
        <Animated.View testID="pull-refresh-page" style={[styles.fill, page]}>
          {child ? <GestureDetector gesture={native} touchAction="pan-y">{scroller as ReactElement}</GestureDetector> : scroller}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1 },
  clip: { overflow: 'hidden' },
  above: { position: 'absolute', top: 0, left: 0, right: 0, height: 0 },
  room: { position: 'absolute', left: 0, right: 0, top: -IOS_ROOM, height: IOS_ROOM, alignItems: 'center', justifyContent: 'center' },
  mark: { position: 'absolute', left: 0, right: 0, height: SIZE, alignItems: 'center', justifyContent: 'center' },
});
