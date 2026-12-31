import type { PredictionMatch, PredictionPick } from '@enhakkore/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { Button, Card, IconButton, OfflineBanner, ScreenHeader, SearchField, SegmentedTabs, Text, useTheme } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Chips } from '../explore/Chips';
import { ClubsView } from './ClubsView';
import { FOOTBALL_TABS, useLive, type FootballTab } from './clubs';
import { PREDICTION_TABS, kickoff, useCommunity, useFeed, type PredictionsTab } from './data';
import { StatusPill, Teams } from './parts';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** Tabs that already have words of their own elsewhere on these pages. */
const TAB_WORDS: Record<FootballTab, string> = {
  live: 'clubs.tab.live',
  fixtures: 'clubs.leagueTab.fixtures',
  results: 'clubs.leagueTab.results',
  tables: 'clubs.tab.tables',
  predictions: 'predictions.section',
  teams: 'clubs.tab.teams',
  leagues: 'clubs.tab.leagues',
};

/**
 * Football: one row of tabs. Live scores, fixtures, results, tables, teams and
 * leagues come from the sports service; Predictions holds the team's own
 * (store-safe: odds, bookmakers and booking codes stay on the website only).
 */
export function PredictionsScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [tab, setTab] = useState<FootballTab>('live');
  const [looking, setLooking] = useState(false);
  const [q, setQ] = useState('');
  const live = useLive();
  const playing = live.data?.available ? live.data.items.length : 0;
  const closeSearch = () => {
    setLooking(false);
    setQ('');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="football">
      <OfflineBanner />
      <ScreenHeader
        variant="compact"
        title={tr('football.title')}
        back
        actions={<IconButton icon={looking ? 'x' : 'search'} label={looking ? tr('common.close') : tr('clubs.search')} onPress={() => (looking ? closeSearch() : setLooking(true))} testID="football-search" />}
      />
      {looking ? (
        <SearchField value={q} onChangeText={setQ} placeholder={tr('clubs.searchPlaceholder')} accessibilityLabel={tr('clubs.search')} clearLabel={tr('clubs.clearSearch')} autoFocus autoCorrect={false} returnKeyType="search" testID="clubs-search" style={{ marginHorizontal: t.space[4], marginBottom: t.space[2] }} />
      ) : null}
      {looking && q.trim() ? null : (
        <View style={{ paddingHorizontal: t.layout.gutter }}>
          <SegmentedTabs
            variant="underline"
            scrollable
            label={tr('football.title')}
            items={FOOTBALL_TABS.map((key) => ({ key, label: tr(TAB_WORDS[key]), badge: key === 'live' ? playing : undefined }))}
            selected={tab}
            onSelect={(key) => {
              closeSearch();
              setTab(key);
            }}
            testID="football-tab"
          />
        </View>
      )}
      {tab === 'predictions' && !(looking && q.trim()) ? <TipsList /> : <ClubsView tab={tab === 'predictions' ? 'live' : tab} q={q} onTab={setTab} />}
    </SafeAreaView>
  );
}

/** The team's predictions by match (Today, Upcoming, Live, Results), its record and the way to the predictions chat. */
function TipsList() {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const [tab, setTab] = useState<PredictionsTab>('today');
  const feed = useFeed(tab);
  const pull = usePullRefresh(feed.refetch);
  const openChat = usePredictionsChat();
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const record = feed.data?.record;

  const header = (
    <View style={{ gap: t.space[3], marginBottom: t.space[2] }}>
      <Text tone="muted">{tr('predictions.subtitle')}</Text>
      <View style={{ borderRadius: 12, padding: t.space[3], backgroundColor: t.colors.surfaceRaised }}>
        <Text variant="caption">{tr('predictions.disclaimer')}</Text>
      </View>
      {record && record.won + record.lost > 0 ? (
        <View style={{ flexDirection: 'row', borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }} accessible accessibilityLabel={tr('predictions.recordLabel', { won: record.won, lost: record.lost })}>
          <Stat label={tr('predictions.won')} value={String(record.won)} />
          <Stat label={tr('predictions.lost')} value={String(record.lost)} />
          <Stat label={tr('predictions.accuracy')} value={record.accuracy != null ? `${record.accuracy}%` : '–'} />
        </View>
      ) : null}
      <Button label={tr('predictions.openChat')} icon="message-circle" variant="secondary" loading={openChat.busy} onPress={() => void openChat.open()} testID="predictions-chat" />
      <Chips items={PREDICTION_TABS.map((k) => ({ key: k, label: tr(`predictions.tab.${k}`) }))} selected={tab} onSelect={(k) => setTab(k as PredictionsTab)} label={tr('predictions.section')} />
    </View>
  );

  const list = feed.data?.matches ?? [];
  let empty: ReactElement;
  if (feed.isPending) empty = <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />;
  else if (feed.isError && !feed.data)
    empty = (
      <Card>
        <Text>{errorMessage(feed.error)}</Text>
        <Button label={tr('common.retry')} variant="secondary" onPress={() => void feed.refetch()} />
      </Card>
    );
  else
    empty = (
      <Card>
        <Text weight="semibold">{tr(`predictions.empty.${tab}`)}</Text>
        <Text tone="muted">{tr('predictions.emptyBody')}</Text>
      </Card>
    );

  return (
    <FlatList
      data={list}
      keyExtractor={(g) => g.match.id}
      contentContainerStyle={{ padding: t.space[4], paddingBottom: t.space[8], gap: t.space[3] }}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderItem={({ item }) => <MatchCard match={item.match} picks={item.selections} locale={locale} />}
      refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
      testID="predictions-list"
    />
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', paddingVertical: t.space[3] }}>
      <Text variant="heading" weight="bold" tabular>{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </View>
  );
}

function MatchCard({ match, picks, locale }: { match: PredictionMatch; picks: PredictionPick[]; locale: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => router.push(`/predictions/match/${encodeURIComponent(match.id)}`)}
      accessibilityRole="link"
      accessibilityLabel={`${match.home.name} – ${match.away.name}`}
      testID="prediction-card"
      style={({ pressed }) => ({ borderRadius: 16, padding: t.space[4], gap: t.space[3], borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, opacity: pressed ? 0.9 : 1 })}
    >
      <Text variant="caption" tone="muted" numberOfLines={1}>{[match.league.name, kickoff(match.kickoffAt, locale)].filter(Boolean).join(' · ')}</Text>
      <Teams match={match} />
      <View style={{ gap: t.space[2], borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: t.space[3] }}>
        {picks.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
            <View style={{ flex: 1 }}>
              <Text variant="caption" tone="muted">{p.marketLabel}</Text>
              <Text weight="bold">{p.label}</Text>
            </View>
            <StatusPill status={p.status} />
          </View>
        ))}
      </View>
    </Pressable>
  );
}

/** Opens the Predictions Community chat, joining it first when needed (as the website's Open chat). */
export function usePredictionsChat() {
  const { t: tr } = useTranslation();
  const community = useCommunity();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const info = community.data ?? (await community.refetch()).data;
      const c = info?.community;
      if (!c) {
        Alert.alert(tr('predictions.openChat'), tr('predictions.noChat'));
        return;
      }
      if (!info?.joined) {
        await api.predictions.join(c.slug);
        void client.invalidateQueries({ queryKey: ['predictions', 'community'] });
      }
      const { id } = await api.chats.openGroup('COMMUNITY', c.id);
      router.push(`/chats/group/${id}`);
    } catch (error) {
      Alert.alert(tr('predictions.openChat'), errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return { open, busy };
}
