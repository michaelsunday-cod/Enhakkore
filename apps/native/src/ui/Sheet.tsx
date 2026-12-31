import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { OverlayScrim, useOverlayMotion } from './Dialog';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';
import { ToastOutlet } from './Toast';

/** How tall a sheet is: as tall as its content, half the screen, or nearly the whole screen. */
export type SheetSnap = 'auto' | 'half' | 'full';

export interface SheetProps {
  visible: boolean;
  /** The close button, the veil, Android back and the escape gesture (when dismissible). */
  onClose: () => void;
  title?: string;
  children?: ReactNode;
  /** Default 'auto': as tall as the content, at most 90% of the screen (then it scrolls). */
  snap?: SheetSnap;
  /** Default true. False: no close button, and the veil and back button do nothing; the content must close it. */
  dismissible?: boolean;
  /** Set it when the sheet has a text field: the sheet then rises above the keyboard. */
  keyboard?: boolean;
  /** Pinned under the content, above the bottom safe area: the sheet's main buttons. */
  footer?: ReactNode;
  /** Default true. False when the content scrolls itself (a FlatList), so lists are not nested. */
  scroll?: boolean;
  /** On the panel; also `${testID}-scrim`, `${testID}-close` and `${testID}-modal` (testID defaults to 'sheet'). */
  testID?: string;
}

/** Grab handle: a short bar at the top of the panel. It and the title row drag the sheet down to close it. */
const HANDLE = { width: 36, height: 4 };
/** Pulled this far, or flicked down, it closes; less than that, it settles back. */
const DRAG_CLOSE = 90;
const DRAG_BACK = { stiffness: 260, damping: 30, mass: 1 } as const;
/** The close button's circle; hitSlop brings its touch area to the 48-point minimum. */
const CLOSE_SIZE = 40;

/**
 * A panel that slides up from the bottom over a soft veil. Slate, 28-point top
 * corners, a grab handle, a title row with a close button, content that
 * scrolls and an optional pinned footer. With reduced motion it fades instead of sliding.
 */
export function Sheet({ visible, onClose, title, children, snap = 'auto', dismissible = true, keyboard = false, footer, scroll = true, testID }: SheetProps) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { mounted, reduce, scrim, panel } = useOverlayMotion(visible);
  // The panel slides by its own height: the window's height until it has been measured.
  const travel = useSharedValue(windowHeight);
  /** How far a finger has pulled it down (not followed with reduced motion, where it only closes). */
  const drag = useSharedValue(0);
  const slide = useAnimatedStyle(
    () => (reduce ? { opacity: panel.value } : { transform: [{ translateY: (1 - panel.value) * travel.value + drag.value }] }),
    [reduce],
  );
  const now = useRef({ visible, onClose });
  now.current = { visible, onClose };
  useEffect(() => {
    if (visible) drag.value = 0;
  }, [visible, drag]);
  const letGo = useCallback(() => {
    now.current.onClose();
    // A screen that keeps it open (a question first) gets it back in place.
    setTimeout(() => {
      if (now.current.visible) drag.value = withSpring(0, DRAG_BACK);
    }, 60);
  }, [drag]);
  const pull = usePanGesture({
    testID: `${testID ?? 'sheet'}-pull`,
    enabled: visible && dismissible,
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      drag.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (!e.canceled && (e.translationY > DRAG_CLOSE || (e.translationY > 24 && e.velocityY > 800))) scheduleOnRN(letGo);
      else drag.value = withSpring(0, DRAG_BACK);
    },
  });
  if (!mounted) return null;

  // While it closes, taps and back presses no longer reach it.
  const close = visible && dismissible ? onClose : undefined;
  const id = testID ?? 'sheet';
  const topGap = insets.top + t.space[2];
  const hasHeader = !!title || dismissible;
  const fills = snap !== 'auto';

  const area: ViewStyle = {
    flex: 1,
    justifyContent: 'flex-end',
    // 'auto' and 'half' leave a strip of the screen above, so it still reads as a sheet.
    paddingTop: snap === 'full' ? topGap : Math.max(topGap, Math.round(windowHeight * 0.1)),
    pointerEvents: 'box-none',
  };

  const header = hasHeader ? (
    <View style={[styles.header, { minHeight: t.touchTarget, gap: t.space[3], paddingLeft: t.layout.gutter, paddingRight: t.space[3], paddingBottom: t.space[2] }]}>
      <View style={styles.grow}>
        {title ? (
          <Text variant="heading" accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
        ) : null}
      </View>
      {dismissible ? (
        <PressableScale
          accessibilityLabel={tr('common.close')}
          onPress={close}
          hitSlop={(t.touchTarget - CLOSE_SIZE) / 2}
          testID={`${id}-close`}
          style={{ width: CLOSE_SIZE, height: CLOSE_SIZE, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="x" size={t.layout.icon.md} color={t.colors.textMuted} />
        </PressableScale>
      ) : null}
    </View>
  ) : null;

  // Without a footer the content keeps clear of the home indicator itself.
  const contentPad = { paddingHorizontal: t.layout.gutter, paddingTop: hasHeader ? t.space[1] : t.space[2], paddingBottom: footer ? t.space[4] : insets.bottom + t.space[4] };
  const body = scroll ? (
    <ScrollView style={fills ? styles.grow : styles.shrink} contentContainerStyle={contentPad} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[fills ? styles.grow : styles.shrink, contentPad]}>{children}</View>
  );

  const sheet = (
    <Animated.View
      testID={testID}
      accessibilityViewIsModal
      onLayout={(e: LayoutChangeEvent) => {
        travel.value = e.nativeEvent.layout.height;
      }}
      style={[
        {
          width: '100%',
          maxWidth: t.layout.maxContent,
          maxHeight: '100%',
          alignSelf: 'center',
          backgroundColor: t.panel,
          borderTopLeftRadius: t.radius.sheet,
          borderTopRightRadius: t.radius.sheet,
          borderWidth: 1,
          borderBottomWidth: 0,
          borderColor: t.colors.border,
          pointerEvents: visible ? 'auto' : 'none',
          ...t.elevation.overlay,
        },
        snap === 'half' ? { height: Math.round(windowHeight * 0.5) } : null,
        snap === 'full' ? styles.grow : null,
        slide,
      ]}
    >
      <GestureDetector gesture={pull}>
        <View collapsable={false}>
          <View aria-hidden style={[styles.handle, { marginVertical: t.space[2], backgroundColor: t.colors.borderControl }]} />
          {header}
        </View>
      </GestureDetector>
      {body}
      {footer ? (
        <View
          style={{
            gap: t.space[2],
            paddingHorizontal: t.layout.gutter,
            paddingTop: t.space[3],
            paddingBottom: insets.bottom + t.space[3],
            borderTopWidth: 1,
            borderTopColor: t.colors.border,
          }}
        >
          {footer}
        </View>
      ) : null}
    </Animated.View>
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => close?.()}
      testID={`${id}-modal`}
    >
      {/* A window of its own on Android, so gestures need their own root. */}
      <GestureHandlerRootView style={styles.grow} onAccessibilityEscape={close}>
        <OverlayScrim progress={scrim} onPress={close} testID={`${id}-scrim`} />
        {keyboard ? (
          // The panel rises with the keyboard. On iPhone the keyboard already covers the home
          // indicator strip, so that strip of padding may sit behind it.
          <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={Platform.OS === 'ios' ? -insets.bottom : 0} style={area}>
            {sheet}
          </KeyboardAvoidingView>
        ) : (
          <View style={area}>{sheet}</View>
        )}
        {/* Toasts shown while it is open appear above it, not hidden behind its window. */}
        {visible ? <ToastOutlet /> : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shrink: { flexGrow: 0, flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  handle: { alignSelf: 'center', width: HANDLE.width, height: HANDLE.height, borderRadius: HANDLE.height / 2 },
});
