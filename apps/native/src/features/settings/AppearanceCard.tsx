import type { ThemeColors } from '@enhakkore/design-tokens';
import { themeChoices, type ThemeChoice } from '@enhakkore/design-tokens/redesign';
import { themeInfo, type ThemeId } from '@enhakkore/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSession } from '@/core/session/SessionProvider';
import { chooseColourTheme, syncColourTheme, useAvailableThemes, useColourTheme } from '@/core/settings/colourTheme';
import { chooseTheme, useThemeChoice } from '@/redesign/themeChoice';
import { buildTheme, Card, followScheme, Icon, PressableScale, Text, useTheme, useToast } from '@/ui';
import { spring } from '@/ui/motion';

const TICK = 20;
type Mode = 'light' | 'dark';

/** A small page drawn in one mode of a theme: a heading, a card with two lines and the main button. Same drawing as the website's. */
function Half({ colors: c, testID }: { colors: ThemeColors; testID?: string }) {
  const bar = (width: DimensionValue, height: number, backgroundColor: string, more?: ViewStyle) => <View style={{ width, height, borderRadius: height / 2, backgroundColor, ...more }} />;
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: c.background, padding: 9, gap: 7 }}>
      {bar('60%', 8, c.text)}
      <View style={{ flex: 1, justifyContent: 'flex-end', borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceRaised, padding: 8, gap: 6 }}>
        {bar('100%', 6, c.textMuted, { opacity: 0.6 })}
        {bar('66%', 6, c.textMuted, { opacity: 0.6 })}
        {bar('80%', 13, c.gold)}
      </View>
    </View>
  );
}

/** A theme as the website shows it: light and dark side by side (or its only mode). */
function Preview({ id, modes }: { id: ThemeId; modes: readonly Mode[] }) {
  const t = useTheme();
  return (
    <View style={{ aspectRatio: 4 / 3, borderRadius: 12, overflow: 'hidden', flexDirection: 'row', borderWidth: 1, borderColor: t.colors.border }}>
      {modes.map((m) => <Half key={m} testID={`theme-preview-${id}-${m}`} colors={buildTheme(id, m).colors} />)}
    </View>
  );
}

/** Two themes in a row. An odd number leaves its last place empty, so no theme looks bigger than the others. */
const COLUMN: ViewStyle = { flexGrow: 1, flexBasis: '44%', maxWidth: 260 };

/** One theme: its preview, its name and a tick that springs in when it is the chosen one, with a stronger edge. */
function ThemeTile({ id, on, label, note, onPress }: { id: ThemeId; on: boolean; label: string; note: string; onPress: () => void }) {
  const t = useTheme();
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => { at.value = withSpring(on ? 1 : 0, spring.indicator); }, [on, at]);
  const tick = useAnimatedStyle(() => ({ opacity: at.value, transform: [{ scale: at.value }] }));
  return (
    <PressableScale
      testID={`colour-theme-${id}`}
      accessibilityRole="radio"
      accessibilityLabel={`${label}. ${note}`}
      accessibilityState={{ checked: on, selected: on }}
      haptic={on ? false : 'selection'}
      onPress={() => { if (!on) onPress(); }}
      containerStyle={COLUMN}
      style={{ padding: 6, borderRadius: 12, borderWidth: on ? 2 : 1, borderColor: on ? t.colors.text : t.colors.borderStrong }}
    >
      <Preview id={id} modes={themeInfo(id).modes as readonly Mode[]} />
      <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space[2], paddingHorizontal: 6 }}>
        <Text variant="label" weight="semibold" style={{ flex: 1 }}>{label}</Text>
        <Animated.View style={[{ width: TICK, height: TICK, borderRadius: TICK / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.text, pointerEvents: 'none' }, tick]}>
          <Icon name="check" size={12} color={t.colors.background} strokeWidth={3.2} />
        </Animated.View>
      </View>
    </PressableScale>
  );
}

/** Light, Dark or Phone as a small screen; Phone is half of each. */
function ModeTile({ mode, theme, on, label, onPress }: { mode: ThemeChoice; theme: ThemeId; on: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  const halves: Mode[] = mode === 'system' ? ['light', 'dark'] : [mode];
  return (
    <PressableScale
      testID={`theme-${mode}`}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, selected: on }}
      haptic={on ? false : 'selection'}
      onPress={() => { if (!on) onPress(); }}
      containerStyle={{ flex: 1, minWidth: 0 }}
      style={{ alignItems: 'center', gap: t.space[1] }}
    >
      {/* The ring keeps its room, so nothing moves when the choice does. */}
      <View style={{ width: '100%', padding: 3, borderRadius: 16, borderWidth: 2, borderColor: on ? t.colors.text : 'transparent' }}>
        <View testID={`mode-preview-${mode}`} style={{ height: 112, flexDirection: 'row', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.borderStrong }}>
          {halves.map((m) => <Half key={m} colors={buildTheme(theme, m).colors} />)}
        </View>
      </View>
      <View style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {on ? <Icon name="check" size={16} strokeWidth={2.6} /> : null}
        <Text variant="label" weight={on ? 'bold' : 'medium'} tone={on ? 'default' : 'muted'} numberOfLines={1}>{label}</Text>
      </View>
    </PressableScale>
  );
}

/**
 * Settings, Appearance. The colour themes an administrator has switched on,
 * each as a small screen in its real colours, then Light, Dark or Phone in the
 * chosen theme. Both apply at once. The theme is also saved to the account, for
 * the website and other phones; light or dark belongs to this phone.
 */
export function AppearanceCard() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { user } = useSession();
  const toast = useToast();
  const chosen = useColourTheme();
  const available = useAvailableThemes();
  const mode = useThemeChoice();
  const member = user?.id ?? null;
  const switchedOff = () => toast.show({ message: tr('settings.theme.switchedOff'), testID: 'theme-switched-off' });

  // Someone may have switched a theme on or off since the app was opened.
  useEffect(() => {
    void syncColourTheme(member).then((moved) => { if (moved) switchedOff(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member]);

  const nameOf = (id: ThemeId) => tr(`settings.theme.names.${id}`, { defaultValue: themeInfo(id).name });
  const pick = async (id: ThemeId) => {
    followScheme(id, mode);
    if ((await chooseColourTheme(id, member)) === 'unavailable') switchedOff();
  };
  const onlyDark = themeInfo(chosen).modes.length === 1;

  return (
    <Card testID="settings-appearance">
      <View style={{ gap: 2 }}>
        <Text variant="heading" weight="bold" accessibilityRole="header">{tr('settings.theme.title')}</Text>
        <Text variant="caption" tone="muted">{tr('settings.theme.body')}</Text>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={tr('settings.theme.colours')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3], rowGap: t.space[4], marginHorizontal: -5 }}>
        {available.map((id) => (
          <ThemeTile key={id} id={id} on={id === chosen} label={nameOf(id)} note={tr(`settings.theme.about.${id}`, { defaultValue: themeInfo(id).description })} onPress={() => void pick(id)} />
        ))}
        {available.length % 2 ? <View style={COLUMN} /> : null}
      </View>
      {onlyDark ? (
        <View testID="mode-only-dark" style={{ flexDirection: 'row', gap: t.space[2], alignItems: 'center' }}>
          <Icon name="moon" size={18} color={t.colors.textMuted} />
          <Text tone="muted" style={{ flex: 1 }}>{tr('settings.theme.onlyDark', { theme: nameOf(chosen) })}</Text>
        </View>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel={tr('settings.theme.mode')} style={{ flexDirection: 'row', gap: t.space[2], marginHorizontal: -5 }}>
          {themeChoices.map((key: ThemeChoice) => (
            <ModeTile key={key} mode={key} theme={chosen} on={key === mode} label={tr(`settings.theme.modes.${key}`)} onPress={() => chooseTheme(key)} />
          ))}
        </View>
      )}
    </Card>
  );
}
