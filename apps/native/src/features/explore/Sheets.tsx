import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';
import { Button, Icon, IconButton, SearchField, Sheet, Switch, Text, useTheme } from '@/ui';
import { CategoryTiles, Chips, type ChipItem } from './Chips';
import { flag } from './data';

/** The countries, to search and pick from; "All countries" first. It takes the place of the filters, in the same sheet. */
function CountryList({ countries, selected, onPick, onBack }: { countries: { code: string; name: string }[]; selected: string; onPick: (code: string) => void; onBack?: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = [{ code: '', name: tr('explore.allCountries') }, ...countries];
    return needle ? all.filter((c) => c.name.toLowerCase().includes(needle) || c.code.toLowerCase() === needle) : all;
  }, [countries, q, tr]);
  return (
    <View style={{ flex: 1, gap: t.space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        {onBack ? <IconButton icon="arrow-left" label={tr('common.back')} onPress={onBack} testID="country-back" /> : null}
        <SearchField value={q} onChangeText={setQ} placeholder={tr('explore.searchCountries')} testID="country-search" style={{ flex: 1 }} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => c.code || 'all'}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        renderItem={({ item }) => {
          const on = item.code === selected;
          return (
            <Pressable onPress={() => onPick(item.code)} accessibilityRole="button" accessibilityState={{ selected: on }} style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[2], opacity: pressed ? 0.6 : 1 })}>
              <View style={{ width: 26, alignItems: 'center' }}>{item.code ? <Text style={{ fontSize: 20 }}>{flag(item.code)}</Text> : <Icon name="globe" size={22} />}</View>
              <Text weight={on ? 'bold' : 'regular'} style={{ flex: 1 }}>{item.name}</Text>
              {on ? <Icon name="check" size={20} /> : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

/** The same list as a sheet of its own (Experiences). */
export function CountrySheet({ visible, countries, selected, onPick, onClose }: { visible: boolean; countries: { code: string; name: string }[]; selected: string; onPick: (code: string) => void; onClose: () => void }) {
  const { t: tr } = useTranslation();
  return (
    <Sheet visible={visible} title={tr('explore.country')} onClose={onClose} snap="full" keyboard scroll={false} testID="country-sheet">
      <CountryList countries={countries} selected={selected} onPick={onPick} />
    </Sheet>
  );
}

function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface FilterValues {
  /** The category within the tab (Sports & Fitness, Meetups…); '' is all of them. */
  cat: string;
  city: string;
  from: string;
  past: boolean;
  /** What the list shows: '' is the usual list (Discover, or All events); else 'upcoming' or 'voting'. */
  show: string;
}

export const NO_FILTERS: FilterValues = { cat: '', city: '', from: '', past: false, show: '' };

/** The "Show" choices for a tab, first one the default. Communities have none. */
export function showOptions(tab: 'activities' | 'communities' | 'events', tr: (k: string) => string): { key: string; label: string }[] {
  if (tab === 'activities') return [{ key: '', label: tr('explore.discover') }, { key: 'upcoming', label: tr('explore.upcoming') }];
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
  // Voting has its own status and category choices; only the country reaches it from here.
  if (show === 'voting') return { ...NO_FILTERS, show };
  return { cat: v.cat, city: v.city, from: tab === 'communities' ? '' : v.from, past: tab === 'events' ? v.past : false, show };
}

/**
 * Every filter in one sheet, in short groups: what to show, the category, where, and when.
 * Picks are a draft until "Show results"; "Clear filters" starts again.
 */
export function FiltersSheet({
  visible,
  tab,
  categories,
  cities,
  country,
  countryName,
  countries,
  onCountry,
  values,
  onApply,
  onClose,
}: {
  visible: boolean;
  tab: 'activities' | 'communities' | 'events';
  /** The tab's categories that have something in them. */
  categories: ChipItem[];
  cities: { name: string; count: number }[];
  /** The country in use ('' is all of them); pressing it opens the list of countries. */
  country: string;
  countryName: string;
  countries: { code: string; name: string }[];
  onCountry: (code: string) => void;
  values: FilterValues;
  onApply: (values: FilterValues) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [draft, setDraft] = useState(values);
  const [picking, setPicking] = useState(false);
  // Each time the sheet opens it starts from the filters in use; a change of country keeps the other picks.
  useEffect(() => {
    if (!visible) return;
    setDraft(values);
    setPicking(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const days = useMemo(
    () => [{ key: '', label: tr('explore.anyDate') }, ...Array.from({ length: 14 }, (_, i) => ({ key: isoDay(i), label: dayLabel(isoDay(i), tr, i18n.language) }))],
    [tr, i18n.language],
  );
  const shows = showOptions(tab, tr);
  const voting = draft.show === 'voting';
  const heading = (text: string) => <Text weight="bold" accessibilityRole="header">{text}</Text>;
  return (
    <Sheet
      visible={visible}
      title={tr(picking ? 'explore.country' : 'explore.filters')}
      onClose={onClose}
      snap={picking ? 'full' : 'auto'}
      keyboard={picking}
      scroll={!picking}
      testID="filters-sheet"
      footer={picking ? undefined : (
        <View style={{ flexDirection: 'row', gap: t.space[2] }}>
          <Button label={tr('explore.clearFilters')} variant="ghost" full={false} onPress={() => onApply(NO_FILTERS)} testID="filters-clear" />
          <View style={{ flex: 1 }}><Button label={tr('explore.showResults')} onPress={() => onApply(filtersFor(tab, draft))} testID="filters-apply" /></View>
        </View>
      )}
    >
      {picking ? (
        <CountryList
          countries={countries}
          selected={country}
          onBack={() => setPicking(false)}
          onPick={(code) => {
            onCountry(code);
            setDraft((d) => ({ ...d, city: '' }));
            setPicking(false);
          }}
        />
      ) : (
        <View style={{ gap: t.space[5] }}>
          {shows.length ? (
            <View style={{ gap: t.space[2] }} testID="filters-show">
              {heading(tr(`explore.tabs.${tab}`))}
              <Chips label={tr(`explore.tabs.${tab}`)} selected={draft.show} onSelect={(show) => setDraft({ ...draft, show })} items={shows} />
            </View>
          ) : null}
          {categories.length && !voting ? (
            <View style={{ gap: t.space[2] }} testID="filters-category">
              {heading(tr('explore.category'))}
              <CategoryTiles label={tr('explore.category')} selected={draft.cat} onSelect={(cat) => setDraft({ ...draft, cat })} items={categories} />
            </View>
          ) : null}
          <View style={{ gap: t.space[2] }} testID="filters-city">
            {heading(tr('explore.country'))}
            <Pressable
              onPress={() => setPicking(true)}
              accessibilityRole="button"
              accessibilityLabel={tr('explore.countryButton', { country: countryName })}
              testID="explore-country"
              style={({ pressed }) => ({ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[3], borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, opacity: pressed ? 0.7 : 1 })}
            >
              <Icon name="globe" size={20} />
              <Text weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{countryName}</Text>
              <Icon name="chevron-right" size={18} color={t.colors.textFaint} />
            </Pressable>
            {voting ? null : country ? (
              <Chips label={tr('explore.city')} selected={draft.city} onSelect={(city) => setDraft({ ...draft, city })} items={[{ key: '', label: tr('explore.allCities') }, ...cities.map((c) => ({ key: c.name, label: c.name, count: c.count }))]} />
            ) : (
              <Text variant="caption" tone="muted">{tr('explore.pickCountryFirst')}</Text>
            )}
          </View>
          {tab !== 'communities' && !voting ? (
            <View style={{ gap: t.space[2] }} testID="filters-date">
              {heading(tr('explore.fromDate'))}
              <Chips label={tr('explore.fromDate')} selected={draft.from} onSelect={(from) => setDraft({ ...draft, from })} items={days} />
            </View>
          ) : null}
          {tab === 'events' && !voting ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
              <Text>{tr('explore.includePast')}</Text>
              <Switch value={draft.past} onValueChange={(past) => setDraft({ ...draft, past })} accessibilityLabel={tr('explore.includePast')} />
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
