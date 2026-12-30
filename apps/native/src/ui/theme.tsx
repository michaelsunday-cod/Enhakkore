import { elevation, fonts, layout, motion, radius, space, touchTarget, type, type CategoryKey, type ThemeColors, type ThemeName } from '@enhakkore/design-tokens';
import { themeFor, type ThemeChoice } from '@enhakkore/design-tokens/redesign';
import { categoryColours, colourThemes } from '@enhakkore/design-tokens/themes';
import { DEFAULT_THEME, modeFor, themeInfo, type ThemeId } from '@enhakkore/shared';
import * as SystemUI from 'expo-system-ui';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Appearance, StyleSheet, useColorScheme, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useColourTheme } from '@/core/settings/colourTheme';
import { useThemeChoice } from '@/redesign/themeChoice';
import { timing, useReducedMotion } from './motion';

export interface Theme {
  /** Which colour theme. */
  id: ThemeId;
  /** Light or dark, as it is being drawn. */
  name: ThemeName;
  colors: ThemeColors;
  /** The accent on a white circle over a photo (a saved heart). */
  onWhite: string;
  /** The one chosen out of several (a day, a filter): fill, words and outline. */
  picked: { fill: string; ink: string; /** The bigger word or number in it. */ strong: string; line: string };
  space: typeof space;
  radius: typeof radius;
  fonts: typeof fonts;
  type: typeof type;
  layout: typeof layout;
  motion: typeof motion;
  elevation: Record<keyof typeof elevation, ViewStyle>;
  /** The ground of what stands in front of the page: sheets, dialogs, messages and quiet buttons. */
  panel: string;
  category: Record<CategoryKey, { color: string; on: string; soft: string }>;
  touchTarget: number;
}

const built = new Map<string, Theme>();

/** A colour theme in light or dark. A theme with one mode always gets that one. The same object every time. */
export function buildTheme(id: ThemeId = DEFAULT_THEME, wanted: ThemeName = 'light'): Theme {
  const mode = modeFor(id, wanted);
  const key = `${id}/${mode}`;
  let theme = built.get(key);
  if (!theme) {
    const c = (colourThemes[id] as Partial<Record<ThemeName, ThemeColors>>)[mode]!;
    // Midnight Horizon marks its choice with gold words on the panel; the other themes fill it.
    const picked = id === 'midnight-horizon' ? { fill: c.header, ink: c.headerAccent, strong: c.onImage, line: c.header } : { fill: c.gold, ink: c.onGold, strong: c.onGold, line: c.gold };
    // Midnight's gold is too pale on white.
    const onWhite = id === 'midnight-horizon' ? c.onGold : (colourThemes[id] as { light: ThemeColors }).light.highlightText;
    // Monochrome is flat: white cards and hairlines, no shadows (approved 30 December 2026).
    const flat = id === 'monochrome';
    theme = { id, name: mode, colors: c, picked, onWhite, panel: flat ? c.surface : c.surfaceRaised, space, radius, fonts, type, layout, motion, elevation: flat ? { raised: {}, overlay: {} } : elevation, category: categoryColours(id, mode), touchTarget };
    built.set(key, theme);
  }
  return theme;
}

const ThemeContext = createContext<Theme>(buildTheme());

const schemeFor = (id: ThemeId, choice: ThemeChoice) => {
  const { modes } = themeInfo(id);
  return modes.length === 1 ? modes[0]! : choice === 'system' ? 'auto' : choice;
};

/** The phone's own pieces (keyboard, date pickers, dialogs, system bars) follow the theme too. */
export function followScheme(id: ThemeId, choice: ThemeChoice) {
  // The web preview has no such setting.
  Appearance.setColorScheme?.(schemeFor(id, choice));
}

/**
 * The theme chosen on this phone (Settings, Appearance), in light or dark.
 * Open the store first, so the first screen is already right. `fixed` draws one
 * theme whatever was chosen: the opening animation, previews and tests.
 */
export function ThemeProvider({ children, fixed }: { children: ReactNode; fixed?: { id: ThemeId; mode: ThemeName } }) {
  const id = useColourTheme();
  const choice = useThemeChoice();
  const phone = useColorScheme();
  const theme = fixed ? buildTheme(fixed.id, fixed.mode) : buildTheme(id, themeFor(choice, phone === 'dark'));
  const live = !fixed;

  useEffect(() => {
    if (live) followScheme(id, choice);
  }, [live, id, choice]);
  // What shows behind the app for a moment, for example while the keyboard moves or the phone turns.
  const ground = theme.colors.background;
  useEffect(() => {
    if (live) void SystemUI.setBackgroundColorAsync(ground).catch(() => undefined);
  }, [live, ground]);

  return (
    <ThemeContext.Provider value={theme}>
      {children}
      {live ? <ThemeFade theme={theme} /> : null}
    </ThemeContext.Provider>
  );
}

/** How long the old theme takes to fade away when the theme changes: a page-length 280 ms, as on the website. */
export const THEME_FADE_MS = timing.page.duration;

/**
 * When the member switches theme or light and dark, the screen does not jump:
 * a veil in the old background colour lies over the new theme for a moment and
 * fades away (280 ms), like the website's theme fade. Touches pass through it.
 * With reduced motion the new theme simply shows at once.
 */
function ThemeFade({ theme }: { theme: Theme }) {
  const reduce = useReducedMotion();
  const key = `${theme.id}/${theme.name}`;
  const last = useRef({ key, ground: theme.colors.background });
  const [veil, setVeil] = useState<string | null>(null);
  const opacity = useSharedValue(0);
  useEffect(() => {
    const before = last.current;
    last.current = { key, ground: theme.colors.background };
    if (before.key === key || reduce) return;
    setVeil(before.ground);
    opacity.value = 1;
    opacity.value = withTiming(0, timing.page, (done) => {
      if (done) scheduleOnRN(setVeil, null);
    });
  }, [key, theme.colors.background, reduce, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  if (!veil) return null;
  return <Animated.View testID="theme-fade" pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veil }, style]} />;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/** The theme's dark side, whatever the mode: for what stands on a dark panel. */
export function useDarkSide(): Theme {
  return buildTheme(useTheme().id, 'dark');
}

/** The other side (dark in light mode, light in dark mode), for what stands on `surfaceInverse`. One-sided themes keep theirs. */
export function useOtherSide(): Theme {
  const t = useTheme();
  return buildTheme(t.id, t.name === 'dark' ? 'light' : 'dark');
}

/** What stands on a dark panel (HeaderPanel) uses the theme's dark colours, so its buttons and chips show in light mode too. */
export function OnDark({ children }: { children: ReactNode }) {
  return <ThemeContext.Provider value={useDarkSide()}>{children}</ThemeContext.Provider>;
}

export function OnInverse({ children }: { children: ReactNode }) {
  return <ThemeContext.Provider value={useOtherSide()}>{children}</ThemeContext.Provider>;
}
