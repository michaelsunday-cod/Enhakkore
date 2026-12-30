import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Switch, Text, useTheme } from '@/ui';
import { Chips } from './Chips';
import { flag } from './data';

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: t.space[4], gap: t.space[3] }}>
          <Text variant="heading" style={{ flex: 1 }} accessibilityRole="header">
            {title}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.close')} hitSlop={10} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={24} color={t.colors.text} />
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}

/** Searchable list of countries; "All countries" first. */
export function CountrySheet({ visible, countries, selected, onPick, onClose }: { visible: boolean; countries: { code: string; name: string }[]; selected: string; onPick: (code: string) => void; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = [{ code: '', name: tr('explore.allCountries') }, ...countries];
    return needle ? all.filter((c) => c.name.toLowerCase().includes(needle) || c.code.toLowerCase() === needle) : all;
  }, [countries, q, tr]);
  return (
    <Sheet visible={visible} title={tr('explore.country')} onClose={onClose}>
      <View style={{ paddingHorizontal: t.space[4], paddingBottom: t.space[2] }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr('explore.searchCountries')}
          placeholderTextColor={t.colors.textFaint}
          autoCorrect={false}
          accessibilityLabel={tr('explore.searchCountries')}
          style={{ minHeight: 48, borderRadius: t.radius.field, borderWidth: 1, borderColor: t.colors.borderStrong, backgroundColor: t.colors.surface, paddingHorizontal: t.space[3], color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 }}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => c.code || 'all'}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const on = item.code === selected;
          return (
            <Pressable
              onPress={() => onPick(item.code)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], backgroundColor: on ? t.colors.surfaceRaised : 'transparent' }}
            >
              <Text style={{ fontSize: 20 }}>{item.code ? flag(item.code) : '🌍'}</Text>
              <Text weight={on ? 'bold' : 'regular'} style={{ flex: 1 }}>
                {item.name}
              </Text>
              {on ? <Ionicons name="checkmark" size={20} color={t.colors.highlightText} /> : null}
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface FilterValues {
  city: string;
  from: string;
  past: boolean;
  /** What the list shows: '' is the usual list (Discover, or All events); else 'upcoming', 'recaps' or 'voting'. */
  show: string;
}

export const NO_FILTERS: FilterValues = { city: '', from: '', past: false, show: '' };

/** The "Show" choices for a tab, first one the default. Communities have none. */
export function showOptions(tab: 'activities' | 'communities' | 'events', tr: (k: string) => string, searching = false): { key: string; label: string }[] {
  if (tab === 'activities') return [{ key: '', label: tr('explore.discover') }, { key: 'upcoming', label: tr('explore.upcoming') }, ...(searching ? [] : [{ key: 'recaps', label: tr('recaps.title') }])];
  if (tab === 'events') return [{ key: '', label: tr('voting.allEvents') }, { key: 'voting', label: tr('voting.tab') }];
  return [];
}

/** A day as the date chips show it: Today, Tomorrow, or "Sat 3 Jan". */
export function dayLabel(iso: string, tr: (k: string) => string, language: string): string {
  if (iso === isoDay(0)) return tr('explore.today');
  if (iso === isoDay(1)) return tr('explore.tomorrow');
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(language === 'sw' ? 'sw-TZ' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Only what the tab can use: no date for communities, past events only on events. */
export function filtersFor(tab: 'activities' | 'communities' | 'events', v: FilterValues): FilterValues {
  const show = showOptions(tab, (k) => k).some((o) => o.key === v.show) ? v.show : '';
  return { city: v.city, from: tab === 'communities' ? '' : v.from, past: tab === 'events' ? v.past : false, show };
}

/**
 * Filters in three short groups: what to show, where, and when.
 * Picks are a draft until "Show results"; "Clear filters" starts again.
 */
export function FiltersSheet({
  visible,
  tab,
  cities,
  countryChosen,
  country,
  onCountry,
  values,
  onApply,
  onClose,
  searching = false,
}: {
  visible: boolean;
  tab: 'activities' | 'communities' | 'events';
  cities: { name: string; count: number }[];
  countryChosen: boolean;
  /** The country in use, shown first; pressing it opens the country list. */
  country?: { label: string; flag: string };
  onCountry?: () => void;
  values: FilterValues;
  onApply: (values: FilterValues) => void;
  onClose: () => void;
  /** Inside search: Recaps cannot be searched, so it is not offered. */
  searching?: boolean;
}) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [draft, setDraft] = useState(values);
  // Each time the sheet opens it starts from the filters in use.
  useEffect(() => {
    if (visible) setDraft(values);
  }, [visible, values]);
  const days = useMemo(
    () => [{ key: '', label: tr('explore.anyDate') }, ...Array.from({ length: 14 }, (_, i) => ({ key: isoDay(i), label: dayLabel(isoDay(i), tr, i18n.language) }))],
    [tr, i18n.language],
  );
  const shows = showOptions(tab, tr, searching);
  // Recaps are a feed of past moments: city and date do not apply to them.
  const recaps = tab === 'activities' && draft.show === 'recaps';
  const heading = (text: string) => (
    <Text variant="label" tone="muted" accessibilityRole="header">
      {text}
    </Text>
  );
  return (
    <Sheet visible={visible} title={tr('explore.filters')} onClose={onClose}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.space[4], gap: t.space[5], paddingBottom: t.space[4] }} keyboardShouldPersistTaps="handled">
        {shows.length ? (
          <View style={{ gap: t.space[2] }} testID="filters-show">
            {heading(tr(`explore.tabs.${tab}`))}
            <Chips label={tr(`explore.tabs.${tab}`)} selected={draft.show} onSelect={(show) => setDraft({ ...draft, show })} items={shows} />
          </View>
        ) : null}
        {country && onCountry ? (
          <View style={{ gap: t.space[2] }}>
            {heading(tr('explore.country'))}
            <Pressable
              onPress={onCountry}
              accessibilityRole="button"
              accessibilityLabel={tr('explore.countryButton', { country: country.label })}
              testID="explore-country"
              style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[3], borderRadius: t.radius.field, borderWidth: 1, borderColor: t.colors.borderStrong, backgroundColor: t.colors.surface }}
            >
              <Text style={{ fontSize: 20 }}>{country.flag}</Text>
              <Text weight="semibold" numberOfLines={1} style={{ flex: 1 }}>
                {country.label}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Pressable>
          </View>
        ) : null}
        {recaps ? null : (
          <View style={{ gap: t.space[2] }} testID="filters-city">
            {heading(tr('explore.city'))}
            {countryChosen ? (
              <Chips label={tr('explore.city')} selected={draft.city} onSelect={(city) => setDraft({ ...draft, city })} items={[{ key: '', label: tr('explore.allCities') }, ...cities.map((c) => ({ key: c.name, label: c.name, count: c.count }))]} />
            ) : (
              <Text tone="muted">{tr('explore.pickCountryFirst')}</Text>
            )}
          </View>
        )}
        {tab !== 'communities' && !recaps ? (
          <View style={{ gap: t.space[2] }} testID="filters-date">
            {heading(tr('explore.fromDate'))}
            <Chips label={tr('explore.fromDate')} selected={draft.from} onSelect={(from) => setDraft({ ...draft, from })} items={days} />
          </View>
        ) : null}
        {tab === 'events' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
            <Text>{tr('explore.includePast')}</Text>
            <Switch value={draft.past} onValueChange={(past) => setDraft({ ...draft, past })} accessibilityLabel={tr('explore.includePast')} />
          </View>
        ) : null}
      </ScrollView>
      <View style={{ gap: t.space[2], paddingHorizontal: t.space[4], paddingBottom: t.space[4] }}>
        <Button label={tr('explore.showResults')} onPress={() => onApply(filtersFor(tab, draft))} testID="filters-apply" />
        <Button label={tr('explore.clearFilters')} variant="ghost" onPress={() => onApply(NO_FILTERS)} testID="filters-clear" />
      </View>
    </Sheet>
  );
}
