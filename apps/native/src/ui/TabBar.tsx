import { elevation } from '@enhakkore/design-tokens';
import { useContext, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { BottomTabBarHeightCallbackContext, type BottomTabBarProps, type BottomTabNavigationOptions } from 'expo-router/tabs';
import { DOCK, dockBottom } from './dock';
import { selection } from './haptics';
import { Icon, type IconName } from './Icon';
import { badgeText, CountBadge } from './IconButton';
import { spring, useReducedMotion } from './motion';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';

/** How far a label may grow with the phone's text size. */
export const TAB_LABEL_MAX_SCALE = 1.2;
/** Air between the dock's edge and the pill behind the chosen tab. */
const INSIDE = 5;
const ICON_ROOM = 28;
/** A long name gets a wider tab, so every name fits on a small phone. */
const share = (label: string) => (label.length > 8 ? 1.3 : 1);
const nameOf = (options: BottomTabNavigationOptions | undefined, route: string) => (typeof options?.tabBarLabel === 'string' ? options.tabBarLabel : (options?.title ?? route));

type TabBarIconOption = NonNullable<BottomTabNavigationOptions['tabBarIcon']>;

/**
 * The `tabBarIcon` option for one tab: its icon at 24 points, with the thicker
 * stroke while the tab is chosen. `options={{ tabBarIcon: tabIcon('compass') }}`.
 */
export function tabIcon(name: IconName): TabBarIconOption {
  return function renderTabIcon({ focused, color, size }) {
    return <TabGlyph name={name} focused={focused} color={String(color)} size={size} />;
  };
}

function TabGlyph({ name, focused, color, size }: { name: IconName; focused: boolean; color: string; size: number }) {
  const t = useTheme();
  return <Icon name={name} size={size} color={color} filled={focused} strokeWidth={focused ? t.layout.icon.strokeActive : t.layout.icon.stroke} />;
}

/** True while the on-screen keyboard is up (iOS says so as it starts to rise, Android once it is up). */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true)),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return shown;
}

/**
 * The app's bottom bar for expo-router Tabs: `<Tabs tabBar={(p) => <TabBar {...p} />}>`.
 *
 * A rounded dock that floats over the page, 64 high, clear of the phone's bottom edge
 * (pages leave room for it: useDockSpace). Each tab shows its `tabBarIcon` and its
 * `title`; the chosen one is filled and bold on a soft pill that springs to it
 * (it jumps there with reduced motion). Presses follow React
 * Navigation's own bar: `tabPress` is emitted first and a listener can cancel it with
 * `preventDefault()`; a long press emits `tabLongPress`. `tabBarHideOnKeyboard`,
 * `tabBarBadge`, `tabBarShowLabel`, `tabBarLabel`, `tabBarAccessibilityLabel` and
 * `tabBarButtonTestID` are honoured; the look itself comes from the theme.
 * Each tab's testID is `tab-<route name>`.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const onHeightChange = useContext(BottomTabBarHeightCallbackContext);
  const keyboardShown = useKeyboardShown();
  const { routes, index } = state;
  const focusedOptions: BottomTabNavigationOptions = descriptors[routes[index]?.key ?? '']?.options ?? {};

  // The tabs share a row that stops at the content width on tablets and the web.
  const side = Math.max(insets.left, insets.right);
  const [rowWidth, setRowWidth] = useState(() => Math.max(0, Math.min(windowWidth - (DOCK.side + INSIDE) * 2 - side * 2, t.layout.maxContent)));
  const shares = routes.map((r) => share(nameOf(descriptors[r.key]?.options, r.name)));
  const unit = rowWidth / Math.max(1, shares.reduce((a, b) => a + b, 0));
  const pillWidth = Math.round(unit * (shares[index] ?? 1) * 100) / 100;
  const target = Math.round(unit * shares.slice(0, index).reduce((a, b) => a + b, 0) * 100) / 100;

  // The pill springs when the chosen tab changes; it jumps on its first placement,
  // when only the width changed (a rotation), and with reduced motion.
  const x = useSharedValue(target);
  const w = useSharedValue(pillWidth);
  const placedOn = useRef(index);
  useEffect(() => {
    const glide = placedOn.current !== index && !reduce;
    x.value = glide ? withSpring(target, spring.indicator) : target;
    w.value = glide ? withSpring(pillWidth, spring.indicator) : pillWidth;
    placedOn.current = index;
  }, [index, target, pillWidth, reduce, x, w]);
  const slide = useAnimatedStyle(() => ({ width: w.value, transform: [{ translateX: x.value }] }));

  // Labels are 11 points (10 on phones narrower than 375) and never shrink below 10 to fit.
  const narrow = windowWidth < t.layout.breakpoint.narrow;
  const labelSize = narrow ? t.type.tabLabel.minSize : t.type.tabLabel.size;
  const grown = labelSize * Math.min(Math.max(fontScale || 1, 1), TAB_LABEL_MAX_SCALE);
  const minScale = Math.min(1, t.type.tabLabel.minSize / grown);

  if (focusedOptions.tabBarHideOnKeyboard && keyboardShown) return null;

  return (
    <View
      testID="tab-bar"
      onLayout={(e) => onHeightChange?.(e.nativeEvent.layout.height)}
      // Only the dock itself takes touches: the page shows and scrolls around it.
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: DOCK.height + dockBottom(insets.bottom), paddingBottom: dockBottom(insets.bottom), paddingHorizontal: DOCK.side + side }}
    >
      <View testID="tab-dock" style={{ flex: 1, width: '100%', maxWidth: t.layout.maxContent, alignSelf: 'center', padding: INSIDE - 1, borderRadius: 24, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.tabBar, ...SHADOW }}>
      <View
        testID="tab-list"
        accessibilityRole="tablist"
        onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
        style={{ flex: 1, flexDirection: 'row' }}
      >
        {/* Drawn first, so it sits behind the icons. */}
        <Animated.View
          aria-hidden
          testID="tab-indicator"
          style={[
            {
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              borderRadius: 19,
              backgroundColor: t.colors.goldSoft,
              pointerEvents: 'none',
            },
            slide,
          ]}
        />
        {routes.map((route, i) => {
          const { options } = descriptors[route.key] ?? { options: {} as BottomTabNavigationOptions };
          const focused = i === index;
          const color = focused ? t.colors.tabActive : t.colors.tabInactive;
          const label = nameOf(options, route.name);
          const badge = options.tabBarBadge;
          // Screen readers hear a count (99+ past 99) or the badge's own words after the name.
          const said = typeof badge === 'number' ? badgeText(badge) : badge ? String(badge) : null;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              selection();
              navigateToTab(route.key);
            }
          };
          const onLongPress = () => {
            emitter.emit({ type: 'tabLongPress', target: route.key });
          };
          return (
            <PressableScale
              key={route.key}
              testID={options.tabBarButtonTestID ?? `tab-${route.name}`}
              accessibilityRole="tab"
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              accessibilityState={{ selected: focused }}
              accessibilityValue={said ? { text: said } : undefined}
              scaleTo={t.motion.scale.tab}
              onPress={onPress}
              onLongPress={onLongPress}
              containerStyle={{ flexGrow: shares[i], flexShrink: 1, flexBasis: 0 }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <View style={{ height: ICON_ROOM, justifyContent: 'center' }}>
                {options.tabBarIcon?.({ focused, color, size: t.layout.icon.lg })}
                <CountBadge
                  badge={typeof badge === 'number' ? badge : badge ? true : undefined}
                  ring={focused ? t.colors.goldSoft : t.colors.tabBar}
                  testID={`tab-${route.name}-badge`}
                  style={{ position: 'absolute', top: typeof badge === 'number' ? -2 : 2, left: t.layout.icon.lg - (typeof badge === 'number' ? 8 : 4) }}
                />
              </View>
              {options.tabBarShowLabel === false ? null : typeof options.tabBarLabel === 'function' ? (
                options.tabBarLabel({ focused, color, position: 'below-icon', children: label })
              ) : (
                <Text
                  variant="micro"
                  weight={focused ? 'bold' : undefined}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={minScale}
                  maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
                  style={{ fontSize: labelSize, lineHeight: t.type.tabLabel.lineHeight, color, textAlign: 'center', alignSelf: 'stretch', marginTop: 1 }}
                >
                  {label}
                </Text>
              )}
            </PressableScale>
          );
        })}
      </View>
      </View>
    </View>
  );
}

const SHADOW = { ...elevation.raised, shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } };
