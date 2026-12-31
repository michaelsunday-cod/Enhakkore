import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme, type IconName } from '@/ui';

/** Rows start their words here: the icon's side padding, the icon and the gap after it. */
const INDENT = 16 + 22 + 12;

/** One rounded card of rows with hairlines between them, under a short quiet heading. */
export function RowGroup({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const t = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ gap: t.space[2] }} testID={testID}>
      {title ? (
        <Text variant="label" tone="muted" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {rows.length ? (
        <View style={{ borderRadius: t.radius.card, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }}>
          {rows.map((row, i) => (
            <Fragment key={row.key ?? i}>
              {i ? <View aria-hidden style={{ height: StyleSheet.hairlineWidth, marginLeft: INDENT, backgroundColor: t.colors.border }} /> : null}
              {row}
            </Fragment>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One row: a line icon, its name, and a second line only when it says something live. */
export function MenuRow({ icon, label, body, count, danger, onPress, end = 'chevron-right', testID }: { icon: IconName; label: string; body?: string | null; count?: number; danger?: boolean; onPress: () => void; /** What the row ends with; null for nothing. */ end?: IconName | null; testID?: string }) {
  const t = useTheme();
  const color = danger ? t.colors.danger : t.colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, body, count ? String(count) : null].filter(Boolean).join(', ')}
      testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 54, paddingVertical: t.space[2], paddingHorizontal: t.space[4], backgroundColor: pressed ? t.colors.surfaceRaised : 'transparent' })}
    >
      <Icon name={icon} size={22} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text weight="medium" style={{ color }}>
          {label}
        </Text>
        {body ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {body}
          </Text>
        ) : null}
      </View>
      {count ? (
        <View style={{ minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary }}>
          <Text variant="caption" weight="semibold" tone="onPrimary" maxFontSizeMultiplier={1.1}>
            {count > 99 ? '99+' : count}
          </Text>
        </View>
      ) : null}
      {end ? <Icon name={end} size={18} color={t.colors.textMuted} /> : null}
    </Pressable>
  );
}
