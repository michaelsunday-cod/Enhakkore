import { useCallback, useRef, type ReactElement, type ReactNode, type Ref, cloneElement } from 'react';
import { Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { GestureDetector, useNativeGesture, usePanGesture } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

/** How much of the finger's way a row follows past its end. */
const GIVE = 0.32;
const BACK = { stiffness: 210, damping: 24, mass: 1, reduceMotion: ReduceMotion.System } as const;

type Row = ReactElement<{
  ref?: Ref<unknown>;
  overScrollMode?: string;
  onLayout?: (e: LayoutChangeEvent) => void;
  onContentSizeChange?: (w: number, h: number) => void;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle?: number;
  children?: ReactNode;
}>;

/** A sideways row that gives a little past its first and last item and springs back. iPhones do this themselves. */
export function SideStretch({ children }: { children: Row }) {
  return Platform.OS === 'ios' ? children : <Stretchy>{children}</Stretchy>;
}

function Stretchy({ children: row }: { children: Row }) {
  const at = useSharedValue(0);
  const box = useSharedValue(0);
  const inner = useSharedValue(0);
  const last = useSharedValue(0);
  const past = useSharedValue(0);
  const shift = useSharedValue(0);
  const native = useNativeGesture({ disableReanimated: true });
  const pan = usePanGesture({
    simultaneousWith: native,
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onBegin: () => {
      'worklet';
      cancelAnimation(shift);
      last.value = 0;
      past.value = 0;
    },
    onUpdate: (e) => {
      'worklet';
      const moved = e.translationX - last.value;
      last.value = e.translationX;
      const end = Math.max(0, inner.value - box.value);
      if (past.value > 0 || (past.value === 0 && moved > 0 && at.value <= 1)) past.value = Math.max(0, past.value + moved);
      else if (past.value < 0 || (moved < 0 && at.value >= end - 1)) past.value = Math.min(0, past.value + moved);
      shift.value = past.value * GIVE;
    },
    onFinalize: () => {
      'worklet';
      past.value = 0;
      if (shift.value !== 0) shift.value = withSpring(0, BACK);
    },
  });
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  const props = useRef(row.props);
  props.current = row.props;
  const onLayout = useCallback((e: LayoutChangeEvent) => { box.value = e.nativeEvent.layout.width; props.current.onLayout?.(e); }, [box]);
  const onContentSizeChange = useCallback((w: number, h: number) => { inner.value = w; props.current.onContentSizeChange?.(w, h); }, [inner]);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { at.value = e.nativeEvent.contentOffset.x; props.current.onScroll?.(e); }, [at]);
  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <Animated.View collapsable={false} style={moving}>
        <GestureDetector gesture={native} touchAction="auto">
          {cloneElement(row, { overScrollMode: 'never', scrollEventThrottle: row.props.scrollEventThrottle ?? 16, onLayout, onContentSizeChange, onScroll })}
        </GestureDetector>
      </Animated.View>
    </GestureDetector>
  );
}
