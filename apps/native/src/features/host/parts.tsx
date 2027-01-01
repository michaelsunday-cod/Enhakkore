import * as Haptics from 'expo-haptics';
import { useMemo, type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, TextInput, View, type TextInputProps, type ScrollViewInstance } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, Switch, Text, useTheme, type IconName, useWindowOnScreen } from '@/ui';
import { nextDays } from './form';

/** Small building blocks for the hosting builder: sheets, rows, pills and steppers. */

export const tap = () => {
  void Haptics.selectionAsync().catch(() => undefined);
};

export function Sheet({ visible, title, onClose, children, footer, testID }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; testID?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  useWindowOnScreen(visible);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID={testID}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space[4], paddingVertical: t.space[3], gap: t.space[3], borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
          <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.close')} hitSlop={10} testID="host-sheet-close" style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}>
            <Icon name="x" size={22} />
          </Pressable>
        </View>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], gap: t.space[5], paddingBottom: t.space[8] }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ padding: t.space[4], borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.background }}>{footer}</View> : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function Label({ children, hint, error }: { children: ReactNode; hint?: string; error?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant="label" weight="semibold">
        {children}
      </Text>
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text variant="caption" tone="danger" weight="semibold" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Input(props: TextInputProps & { multiline?: boolean }) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.colors.textFaint}
      {...props}
      style={[
        { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: t.colors.borderStrong, backgroundColor: t.colors.surface, paddingHorizontal: t.space[3], paddingVertical: props.multiline ? t.space[3] : 0, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 },
        props.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null,
        props.style,
      ]}
    />
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Label hint={hint} error={error}>
        {label}
      </Label>
      {children}
    </View>
  );
}

/** One choice in a wrapping row; the selected one in navy. */
export function Pill({ label, on, danger, yes, onPress, testID }: { label: string; on: boolean; /** Red outline and words: declines or cancels. */ danger?: boolean; /** Green: says yes to someone (accepts a request). */ yes?: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: danger ? t.colors.danger : yes ? t.colors.success : on ? t.colors.primary : t.colors.border, backgroundColor: yes ? t.colors.success : on && !danger ? t.colors.primary : t.colors.surface, opacity: pressed ? 0.85 : 1 })}
    >
      <Text variant="label" weight="semibold" style={{ color: danger ? t.colors.danger : yes ? t.colors.onStatus : on ? t.colors.onPrimary : t.colors.text }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Pills<K extends string>({ items, value, onChange, testPrefix }: { items: [K, string][]; value: K | K[]; onChange: (key: K) => void; testPrefix?: string }) {
  const chosen = Array.isArray(value) ? value : [value];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map(([key, label]) => (
        <Pill key={key} label={label} on={chosen.includes(key)} onPress={() => onChange(key)} testID={testPrefix ? `${testPrefix}-${key}` : undefined} />
      ))}
    </View>
  );
}

/** Two to four equal choices in one pill. */
export function Segment<K extends string>({ items, value, onChange, label }: { items: [K, string][]; value: K; onChange: (key: K) => void; label: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', padding: 4, borderRadius: 999, backgroundColor: t.colors.surfaceRaised, borderWidth: 1, borderColor: t.colors.border }}>
      {items.map(([key, text]) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => {
              tap();
              onChange(key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            testID={`host-seg-${key}`}
            style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: on ? t.colors.primary : 'transparent', paddingHorizontal: 4 }}
          >
            <Text variant="label" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: on ? t.colors.onPrimary : t.colors.textMuted }}>
              {text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({ label, hint, value, onChange, testID }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; testID?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="semibold">{label}</Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} testID={testID} />
    </View>
  );
}

/** − [n] + with an optional "no limit". */
export function Stepper({ value, onChange, min = 1, max = 100000, placeholder, label, testID }: { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; placeholder?: string; label: string; testID?: string }) {
  const t = useTheme();
  const clamp = (x: number) => Math.max(min, Math.min(max, x));
  const btn = { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: t.colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surface } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable onPress={() => { tap(); onChange(value && value > min ? value - 1 : null); }} accessibilityRole="button" accessibilityLabel={`${label} −`} style={btn}>
        <Icon name="minus" size={22} />
      </Pressable>
      <Input
        value={value == null ? '' : String(value)}
        onChangeText={(s) => {
          const n = Number(s.replace(/[^0-9]/g, ''));
          onChange(s.trim() === '' || !n ? null : clamp(n));
        }}
        keyboardType="number-pad"
        placeholder={placeholder ?? '∞'}
        accessibilityLabel={label}
        testID={testID}
        style={{ width: 84, textAlign: 'center' }}
      />
      <Pressable onPress={() => { tap(); onChange(clamp((value ?? min - 1) + 1)); }} accessibilityRole="button" accessibilityLabel={`${label} +`} style={btn}>
        <Icon name="plus" size={22} />
      </Pressable>
    </View>
  );
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function niceDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const day = new Date(y, m - 1, d);
  return `${DOW[day.getDay()]} ${d} ${MON[m - 1]}`;
}

/** The next 120 days as tappable tiles, today first. */
export function DayStrip({ value, onPick, from, testID }: { value: string; onPick: (d: string) => void; from?: string; testID?: string }) {
  const t = useTheme();
  const days = useMemo(() => {
    const all = nextDays(120);
    return from ? all.filter((d) => d >= from) : all;
  }, [from]);
  // Opens with the chosen day in sight, not on today. Only once: picking a day never moves the strip.
  const strip = useRef<ScrollViewInstance>(null);
  const placed = useRef(false);
  const place = () => {
    const at = days.indexOf(value);
    if (!placed.current && at > 2) strip.current?.scrollTo({ x: (at - 2) * 66, animated: false });
    placed.current = true;
  };
  return (
    <ScrollView ref={strip} onContentSizeChange={place} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }} testID={testID}>
      {days.map((d, i) => {
        const [y, m, dd] = d.split('-').map(Number);
        const date = new Date(y, m - 1, dd);
        const on = d === value;
        return (
          <Pressable
            key={d}
            onPress={() => {
              tap();
              onPick(d);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={niceDate(d)}
            testID={`host-day-${i}`}
            style={{ width: 58, height: 72, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 2, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.primary : t.colors.surface }}
          >
            <Text variant="caption" style={{ color: on ? t.colors.onPrimary : t.colors.textMuted }}>
              {DOW[date.getDay()]}
            </Text>
            <Text variant="heading" style={{ color: on ? t.colors.onPrimary : t.colors.text }}>
              {dd}
            </Text>
            <Text variant="caption" style={{ color: on ? t.colors.onPrimary : t.colors.textFaint, fontSize: 11 }}>
              {MON[m - 1]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A canvas row: icon, label, what is filled in, and a tick or a dot. */
export function Row({ icon, label, value, done, required, onPress, testID }: { icon: IconName; label: string; value?: string; done?: boolean; required?: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${value}` : label}
      testID={testID}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 60, paddingHorizontal: t.space[4], paddingVertical: t.space[2], backgroundColor: pressed ? t.colors.surfaceRaised : t.colors.surface })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}>
        <Icon name={icon} size={18} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text weight="semibold" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="caption" tone={value ? 'muted' : 'faint'} numberOfLines={2}>
          {value || ' '}
        </Text>
      </View>
      {done ? <Icon name="check" size={18} strokeWidth={2.5} /> : required ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.warning }} /> : null}
      <Icon name="chevron-right" size={18} color={t.colors.textMuted} />
    </Pressable>
  );
}

/** A choice card with a radio dot. */
export function RadioCard({ title, body, on, onPress, testID }: { title: string; body: string; on: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 60, padding: t.space[3], borderRadius: 12, borderWidth: 1.5, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.surfaceRaised : t.colors.surface }}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? t.colors.primary : t.colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
        {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.primary }} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text weight="semibold">{title}</Text>
        <Text variant="caption" tone="muted">
          {body}
        </Text>
      </View>
    </Pressable>
  );
}

/** A removable chip. */
export function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={tr('host.remove', { what: label })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: t.colors.surfaceRaised }}>
      <Text variant="label" weight="semibold">
        {label}
      </Text>
      <Icon name="x" size={14} color={t.colors.textMuted} />
    </Pressable>
  );
}
