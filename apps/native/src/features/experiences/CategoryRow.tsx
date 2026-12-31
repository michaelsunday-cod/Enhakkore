import type { PlaceSection } from '@enhakkore/api-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActionSheet, HRail, Icon, Text, useItemLayouts, useTheme, type IconName } from '@/ui';
import { lightTap } from '@/ui/motion';

/** The order they stand in: somewhere to stay, somewhere to eat, something to see, somewhere to gather. */
export const CATEGORY_ORDER: readonly PlaceSection[] = ['STAYS', 'FOOD', 'ATTRACTIONS', 'VENUES'];

const CATEGORY_ICONS: Record<string, IconName> = { STAYS: 'bed-double', FOOD: 'utensils', ATTRACTIONS: 'landmark', VENUES: 'building-2' };
/** The line icon of a category; a pin for one this version of the app does not know. */
export const categoryIcon = (key: string): IconName => CATEGORY_ICONS[key] ?? 'map-pin';

type Choice = PlaceSection | 'ALL';
const CHOICES: readonly Choice[] = ['ALL', ...CATEGORY_ORDER];

/** The categories: an icon over a word, a line under the chosen one, and "More" when they do not all fit. */
export function CategoryRow({ selected, onSelect }: { selected: PlaceSection | ''; onSelect: (key: PlaceSection | '') => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { layouts, onItemLayout } = useItemLayouts<Choice>();
  const [room, setRoom] = useState(0);
  const [content, setContent] = useState(0);
  const [all, setAll] = useState(false);
  const chosen: Choice = selected || 'ALL';
  const word = (key: Choice) => (key === 'ALL' ? tr('explore.all') : tr(`xp.short.${key}`));
  const icon = (key: Choice): IconName => (key === 'ALL' ? 'layout-grid' : categoryIcon(key));
  const pick = (key: Choice) => {
    if (key !== chosen) lightTap();
    onSelect(key === 'ALL' ? '' : key);
  };
  const cell = (label: string, name: IconName, on: boolean) => (
    <>
      <Icon name={name} size={24} color={on ? t.colors.text : t.colors.textMuted} />
      <Text variant="caption" weight={on ? 'bold' : 'semibold'} numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: on ? t.colors.text : t.colors.textMuted }}>{label}</Text>
    </>
  );
  // Measured on the whole row, so showing "More" cannot make itself appear and disappear.
  const more = room > 0 && content > room + 1;
  return (
    <View testID="xp-categories" onLayout={(e) => setRoom(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <HRail accessibilityRole="tablist" accessibilityLabel={tr('xp.categories')} testID="xp-categories-row" keepInView={layouts[chosen] ?? null} onContentSizeChange={setContent} style={{ marginHorizontal: 0 }} contentContainerStyle={{ paddingHorizontal: t.space[4], paddingVertical: 0, gap: 20 }}>
          {CHOICES.map((key) => {
            const on = key === chosen;
            return (
              <Pressable key={key} onLayout={onItemLayout(key)} onPress={() => pick(key)} accessibilityRole="tab" accessibilityLabel={word(key)} accessibilityState={{ selected: on }} hitSlop={{ left: 8, right: 8 }} testID={`xp-chip-${key}`} style={{ minWidth: 40, minHeight: 66, alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                {cell(word(key), icon(key), on)}
                <View aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, borderRadius: 2, backgroundColor: on ? t.colors.text : 'transparent' }} />
              </Pressable>
            );
          })}
        </HRail>
      </View>
      {more ? (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button" accessibilityLabel={`${tr('xp.more')}, ${tr('xp.categories')}`} testID="xp-more" style={({ pressed }) => ({ minWidth: 64, minHeight: 66, paddingHorizontal: t.space[3], alignItems: 'center', justifyContent: 'center', gap: 5, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: t.colors.border, opacity: pressed ? 0.6 : 1 })}>
          {cell(tr('xp.more'), 'list-filter', true)}
        </Pressable>
      ) : null}
      <ActionSheet visible={all} title={tr('xp.categories')} onClose={() => setAll(false)} testID="xp-more-sheet" actions={CHOICES.map((key) => ({ key, label: key === 'ALL' ? tr('explore.all') : tr(`xp.long.${key}`), icon: icon(key), onPress: () => pick(key) }))} />
    </View>
  );
}
