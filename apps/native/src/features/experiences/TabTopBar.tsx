import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';
import { Icon, Text, useTheme, type IconName } from '@/ui';
import { LandingMark } from '@/ui/Logo';

/** What the round search field does on a tab: type to look, and perhaps filters at its end. */
export interface TabSearch {
  value: string;
  onChange: (text: string) => void;
  /** The keyboard's search key. Without it, results follow the typing. */
  onSubmit?: () => void;
  onClear: () => void;
  placeholder: string;
  /** The field's full name for screen readers. */
  label: string;
  testID: string;
}

/**
 * The top row of Experiences, Travel and Impact, the same as Explore's: the logo (which
 * names the tab for screen readers), the search, one icon of the tab's own, and the account.
 */
export function TabTopBar({ title, search, filters, action, testID }: { title: string; search: TabSearch; filters?: { label: string; onPress: () => void; /** Something other than the usual is chosen. */ on?: boolean; testID: string }; action?: { icon: IconName; label: string; onPress: () => void; testID: string }; testID: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space[4], paddingTop: t.space[2] }}>
      <View accessible accessibilityRole="header" accessibilityLabel={title} style={{ width: 44 }}>
        <LandingMark size={34} />
      </View>
      <View style={{ flex: 1, height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, marginRight: 6, backgroundColor: t.colors.surfaceRaised }}>
        <Ionicons name="search" size={19} color={t.colors.text} />
        <TextInput
          value={search.value}
          onChangeText={search.onChange}
          onSubmitEditing={search.onSubmit}
          returnKeyType="search"
          autoCorrect={false}
          placeholder={search.placeholder}
          placeholderTextColor={t.colors.textMuted}
          selectionColor={t.colors.focus}
          accessibilityLabel={search.label}
          maxFontSizeMultiplier={1.2}
          testID={search.testID}
          style={{ flex: 1, minWidth: 0, height: 42, paddingVertical: 0, paddingHorizontal: 9, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 }}
        />
        {search.value ? (
          <Pressable onPress={search.onClear} accessibilityRole="button" accessibilityLabel={tr('explore.clearSearch')} hitSlop={{ top: 4, bottom: 4 }} testID={`${search.testID}-clear`} style={{ width: 36, height: 42, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="x" size={18} color={t.colors.textMuted} />
          </Pressable>
        ) : null}
        {filters ? (
          <Pressable onPress={filters.onPress} accessibilityRole="button" accessibilityLabel={filters.label} hitSlop={{ top: 4, bottom: 4 }} testID={filters.testID} style={({ pressed }) => ({ width: 44, height: 42, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Icon name="sliders-horizontal" size={20} color={t.colors.text} />
            {filters.on ? <View aria-hidden style={{ position: 'absolute', right: 9, top: 9, width: 7, height: 7, borderRadius: 4, backgroundColor: t.colors.text }} /> : null}
          </Pressable>
        ) : null}
      </View>
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} testID={action.testID} hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Icon name={action.icon} size={25} color={t.colors.text} />
        </Pressable>
      ) : null}
      <Pressable onPress={() => router.push('/me')} accessibilityRole="button" accessibilityLabel={tr('tabs.me')} testID="account-button" hitSlop={4} style={({ pressed }) => ({ width: 42, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
        <Ionicons name="person-circle-outline" size={28} color={t.colors.text} />
      </Pressable>
    </View>
  );
}

/** A heading over a block of a page. */
export function BlockTitle({ children }: { children: string }) {
  return <Text weight="bold" accessibilityRole="header" style={{ fontSize: 19, lineHeight: 25 }}>{children}</Text>;
}
