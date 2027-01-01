import { useDockSpace } from '@/ui/dock';
import { Image } from 'expo-image';
import { sized } from '@/core/images';
import { router } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme, statusColours, type StatusTone } from '@/ui';
import { Chips } from '../explore/Chips';
import { FILTERS, countKey, sectionsFor, shortDate, useMyVotes, useVotingList, type CampaignCard, type FilterKey, type Phase } from './data';
import { VoteArt } from './memberParts';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';

const PHASE_TONE: Partial<Record<Phase, StatusTone>> = { OPEN: 'info', PAUSED: 'muted', UPCOMING: 'muted' };

export function usePhaseColors() {
  const t = useTheme();
  return (phase: Phase) => statusColours(t, PHASE_TONE[phase] ?? 'muted');
}

/**
 * Explore → Events → Voting. Shows the saved copy at once and refreshes in
 * the background. No vote counts or rankings here: only campaign facts.
 */
export function VotingList({ header, q, country }: { header: ReactElement; q: string; country: string }) {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [category, setCategory] = useState('');
  const list = useVotingList(q, country, category);
  const own = useMyVotes();
  const mine = (own.data?.items ?? []).length > 0;
  const pull = usePullRefresh(() => Promise.all([list.refetch(), own.refetch()]));
  const data = list.data;
  const sections = sectionsFor(data, filter);

  return (
    <ScrollView
      contentContainerStyle={{ padding: t.space[4], gap: t.space[3], paddingBottom: t.space[10] + dock }}
      refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
      keyboardShouldPersistTaps="handled"
      testID="voting-list"
    >
      {header}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Button grow icon="plus" label={tr('memberVote.newVote')} onPress={() => router.push('/voting/new' as never)} testID="voting-new" />
        {mine ? <Button grow variant="secondary" label={tr('memberVote.yourVotes')} onPress={() => router.push('/voting/mine' as never)} testID="voting-mine-list" /> : null}
      </View>
      <Chips label={tr('voting.status')} selected={filter} onSelect={(k) => setFilter(k as FilterKey)} items={FILTERS.map((k) => ({ key: k, label: tr(`voting.filters.${k}`) }))} />
      {data && data.categories.length > 1 ? (
        <Chips label={tr('explore.category')} selected={category} onSelect={setCategory} items={[{ key: '', label: tr('voting.allCategories') }, ...data.categories.map((c) => ({ key: c.key, label: c.key, count: c.count }))]} />
      ) : null}

      {list.isError && !data ? (
        <Card>
          <Text>{tr('voting.loadError')}</Text>
          <Button label={tr('common.retry')} variant="secondary" onPress={() => void list.refetch()} />
        </Card>
      ) : !data ? (
        <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
      ) : sections.length === 0 ? (
        <Card testID="voting-empty">
          <Text weight="bold">{tr('voting.emptyTitle')}</Text>
          <Text tone="muted">{tr('memberVote.emptyBody')}</Text>
        </Card>
      ) : (
        sections.map(([key, items]) => (
          <View key={key} style={{ gap: t.space[2] }}>
            <Text variant="heading">{tr(`voting.sections.${key}`)}</Text>
            {items.map((c) => <CampaignRow key={`${key}-${c.id}`} c={c} />)}
          </View>
        ))
      )}
    </ScrollView>
  );
}

function CampaignRow({ c }: { c: CampaignCard }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const colors = usePhaseColors()(c.phase);
  const when = c.phase === 'UPCOMING' ? tr('voting.opens', { when: shortDate(c.opensAt) }) : c.phase === 'CLOSED' ? tr('voting.closed', { when: shortDate(c.closesAt) }) : tr('voting.closes', { when: shortDate(c.closesAt) });
  return (
    <Pressable onPress={() => router.push(`/voting/${c.slug}` as never)} accessibilityRole="link" accessibilityLabel={c.title} testID={`voting-card-${c.slug}`} style={({ pressed }) => ({ borderRadius: 16, overflow: 'hidden', backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, opacity: pressed ? 0.9 : 1 })}>
      <View style={{ flexDirection: 'row', gap: 12, padding: 12 }}>
        <View style={{ width: 84, height: 84, borderRadius: 12, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
          {c.byMember && !c.coverImage ? <View style={{ position: 'absolute', inset: 0 }}><VoteArt kind={c.kind} cover={null} width={84} /></View> : c.coverImage ? <Image source={{ uri: sized(c.coverImage, 84) }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={150} recyclingKey={c.id} accessibilityIgnoresInvertColors /> : <Icon name="trophy" size={28} color={t.colors.textMuted} />}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text weight="bold" numberOfLines={2}>{c.title}</Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>{tr('voting.by', { name: c.organiserName })}</Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>{[c.category, c.country?.name, tr(countKey(c), { count: c.candidates })].filter(Boolean).join(', ')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.bg }}>
              <Text variant="caption" weight="bold" style={{ color: colors.fg }}>{tr(`voting.phase.${c.phase}`)}</Text>
            </View>
            <Text variant="caption" numberOfLines={1} style={{ flexShrink: 1 }}>{when}</Text>
          </View>
        </View>
        <Icon name="chevron-right" size={18} color={t.colors.textMuted} style={{ alignSelf: 'center' }} />
      </View>
    </Pressable>
  );
}
