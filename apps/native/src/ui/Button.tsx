import { useEffect, useState } from 'react';
import { type GestureResponderEvent, type PressableProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from './Icon';
import { spring, timing, useReducedMotion } from './motion';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme, type Theme } from './theme';
import { Loader } from './Loader';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'dangerOutline' | 'dangerText' | 'success' | 'waiting';
export type ButtonSize = 'lg' | 'md' | 'sm';
export type ButtonShape = 'rounded' | 'pill';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  /**
   * 'primary' (default): gold, the screen's main action. 'secondary': slate with an outline.
   * 'outline': a gold outline with gold words ("Get involved"). 'ghost': words only. 'danger': red, for
   * deleting and signing out. 'dangerOutline': the same, quieter: declining, leaving, or where it repeats in a
   * list. 'dangerText': red words only, for cancelling.
   * 'success': green, only for saying yes to someone or something (Accept, Confirm the score) and for a yes
   * the server has confirmed that can still be pressed ("Joined", "Going"). Join, Continue, Send and Save stay
   * primary. 'waiting': grey with a clock, while someone else has yet to answer.
   */
  variant?: ButtonVariant;
  /** Height: lg 52, md 48 (default), sm 40. A small button's touch area still reaches 48. */
  size?: ButtonSize;
  /** An icon beside the label. While loading, the spinner takes its place. */
  icon?: IconName;
  /** Which side of the label the icon sits on. Default 'start'. */
  iconPosition?: 'start' | 'end';
  /** 'rounded' (default, 12-point corners) or 'pill' (fully rounded). */
  shape?: ButtonShape;
  /** Shows a spinner, takes no presses and is announced as busy. */
  loading?: boolean;
  /** Default true: as wide as its container. False: as wide as its label. */
  full?: boolean;
  /** Shares a row equally with its neighbours (flex 1), for button rows that must not wrap. */
  grow?: boolean;
  /**
   * Done: the button turns green with a tick that pops in, takes no presses and is
   * announced. Set it only once the server has confirmed (never before), and pass the
   * done words as the label ("Published"). With Reduce Motion the tick simply appears.
   */
  success?: boolean;
}

/** The tick on a done button: it grows in with a small spring, or appears at once with Reduce Motion. */
function SuccessTick({ size, color }: { size: number; color: string }) {
  const reduce = useReducedMotion();
  const grow = useSharedValue(reduce ? 1 : 0.3);
  const show = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    grow.value = reduce ? 1 : withSpring(1, spring.heart);
    show.value = reduce ? 1 : withTiming(1, timing.micro);
  }, [reduce, grow, show]);
  const style = useAnimatedStyle(() => ({ opacity: show.value, transform: [{ scale: grow.value }] }));
  return (
    <Animated.View style={style} testID="button-success-tick">
      <Icon name="circle-check" size={size} color={color} strokeWidth={2.25} />
    </Animated.View>
  );
}

/** The colours of a button in one state. */
export interface ButtonLook {
  fill: string;
  ink: string;
  border: string;
  borderWidth: number;
}

/** A gold outline is a little heavier than a hairline, so it reads as a button and not a box. */
const OUTLINE_WIDTH = 1.5;

/** The fill, label and outline of a variant, pressed or not, available or not (all theme roles). */
export function buttonLook(t: Theme, variant: ButtonVariant, state: { pressed?: boolean; disabled?: boolean } = {}): ButtonLook {
  const c = t.colors;
  // Waiting is a state, not an unavailable button: the words stay readable either way.
  if (variant === 'waiting') return { fill: c.surfaceRaised, ink: c.textMuted, border: c.surfaceRaised, borderWidth: 1 };
  if (state.disabled) {
    // Every variant rests quietly on slate with faint words; a ghost keeps no fill.
    return variant === 'ghost' || variant === 'dangerText'
      ? { fill: 'transparent', ink: c.textFaint, border: 'transparent', borderWidth: 1 }
      : { fill: c.surfaceRaised, ink: c.textFaint, border: c.border, borderWidth: 1 };
  }
  const pressed = !!state.pressed;
  switch (variant) {
    case 'success':
      return { fill: c.success, ink: c.onStatus, border: c.success, borderWidth: 1 };
    case 'primary':
      return { fill: pressed ? c.goldPressed : c.gold, ink: c.onGold, border: pressed ? c.goldPressed : c.gold, borderWidth: 1 };
    case 'secondary':
      return { fill: pressed ? c.surfaceRaised : t.panel, ink: c.text, border: c.borderControl, borderWidth: 1 };
    case 'outline':
      return { fill: pressed ? c.goldSoft : 'transparent', ink: c.highlightText, border: c.highlightText, borderWidth: OUTLINE_WIDTH };
    case 'ghost':
      return { fill: 'transparent', ink: c.text, border: 'transparent', borderWidth: 1 };
    case 'danger':
      return { fill: c.danger, ink: c.onStatus, border: c.danger, borderWidth: 1 };
    case 'dangerOutline':
      return { fill: pressed ? c.dangerSurface : 'transparent', ink: c.danger, border: c.danger, borderWidth: 1 };
    case 'dangerText':
      return { fill: 'transparent', ink: c.danger, border: 'transparent', borderWidth: 1 };
  }
}

/** Height, side padding, label size and icon size of each size. */
function sizeOf(t: Theme, size: ButtonSize) {
  if (size === 'lg') return { height: 52, padding: t.space[6], text: t.type.input, icon: t.layout.icon.md };
  if (size === 'sm') return { height: 40, padding: t.space[4], text: t.type.label, icon: t.layout.icon.sm };
  return { height: t.touchTarget, padding: t.space[6], text: t.type.body, icon: 18 };
}

/**
 * The app's button. Primary is champagne gold with an obsidian label; it gives a little
 * under the finger (only dims when the phone asks for less motion) and the main and
 * danger actions tap back lightly. Disabled buttons rest on slate with faint words.
 */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  icon,
  iconPosition = 'start',
  shape = 'rounded',
  loading,
  disabled,
  full = true,
  grow = false,
  success = false,
  accessibilityState,
  onPress,
  onPressIn,
  onPressOut,
  ...passed
}: ButtonProps) {
  // <Link asChild> hands its child a style of its own, which would wipe the button's fill and outline.
  const { style: _fromLink, ...rest } = passed as typeof passed & { style?: unknown };
  const t = useTheme();
  const inactive = !!disabled || !!loading || success;
  const [pressed, setPressed] = useState(false);
  // A press that turns into loading or disabled may never see its release.
  useEffect(() => {
    if (inactive) setPressed(false);
  }, [inactive]);

  // Loading keeps the button's own colours (only the spinner shows it is working).
  const look = success
    ? { fill: t.colors.success, ink: t.colors.onStatus, border: t.colors.success, borderWidth: 1 }
    : buttonLook(t, variant, { pressed: pressed && !inactive, disabled: !!disabled && !loading });
  const box = sizeOf(t, size);
  const mark = icon ?? (variant === 'waiting' ? 'clock' : undefined);
  const glyph = success ? (
    <SuccessTick size={box.icon} color={look.ink} />
  ) : loading ? (
    <Loader size="small" color={look.ink} />
  ) : mark ? (
    <Icon name={mark} size={box.icon} color={look.ink} strokeWidth={t.layout.icon.strokeActive} />
  ) : null;
  const glyphAtEnd = !success && !!icon && iconPosition === 'end';

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ ...accessibilityState, disabled: inactive && !success, busy: !!loading }}
      accessibilityLiveRegion={success ? 'polite' : undefined}
      disabled={inactive}
      haptic={variant === 'primary' || variant === 'danger' || variant === 'dangerOutline' ? 'light' : false}
      hitSlop={box.height < t.touchTarget ? (t.touchTarget - box.height) / 2 : undefined}
      onPressIn={(e: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(e);
      }}
      onPress={onPress}
      containerStyle={grow ? { flex: 1, minWidth: 0 } : { alignSelf: full ? 'stretch' : 'flex-start' }}
      style={{
        minHeight: box.height,
        paddingHorizontal: box.padding,
        paddingVertical: t.space[1],
        borderRadius: shape === 'pill' ? t.radius.pill : t.radius.button,
        backgroundColor: look.fill,
        borderWidth: look.borderWidth,
        borderColor: look.border,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: t.space[2],
      }}
      {...rest}
    >
      {glyphAtEnd ? null : glyph}
      <Text
        variant="label"
        weight="semibold"
        center
        // Words stay on one line (a label wrapping inside a button looks broken); they shrink a little first.
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={{ color: look.ink, fontSize: box.text.size, lineHeight: box.text.lineHeight, flexShrink: 1 }}
      >
        {label}
      </Text>
      {glyphAtEnd ? glyph : null}
    </PressableScale>
  );
}
