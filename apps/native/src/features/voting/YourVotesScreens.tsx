import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { client } from '@/core/api';
import { Button, Screen, ScreenHeader, Text, useConfirm, useTheme } from '@/ui';
import { Loader } from '@/ui/Loader';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { useMyVotes, voteFailure, voteTime, votingKeys, type MyVote, type VoteDetail, type VoteTotals } from './data';
import { Action, InviteSheet, Note, VoteArt, VotePicture, VoteResults } from './memberParts';

function useStateWords() {
  const { t: tr } = useTranslation();
  return (v: MyVote) =>
    v.status === 'DRAFT' ? tr('memberVote.draft')
    : v.status === 'CANCELLED' ? tr('memberVote.cancelled')
    : v.phase === 'UPCOMING' ? tr('voting.opens', { when: voteTime(v.opensAt) })
    : v.phase === 'OPEN' ? tr('memberVote.openUntil', { when: voteTime(v.closesAt) })
    : v.phase === 'PAUSED' ? tr('memberVote.pausedByTeam')
    : tr('voting.closed', { when: voteTime(v.closesAt) });
}

/** The votes this member made: drafts to finish, and votes to look after. */
export function YourVotesScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const list = useMyVotes();
  const pull = usePullRefresh(list.refetch);
  const stateOf = useStateWords();
  const items = list.data?.items;
  return (
    <Screen header={<ScreenHeader variant="compact" title={tr('memberVote.yourVotes')} back />} refresh={pull} testID="your-votes">
      {!items ? (
        list.isError ? <View style={{ gap: t.space[3] }}><Note bad>{voteFailure(list.error, tr('memberVote.listFailed'))}</Note><Button variant="secondary" label={tr('common.retry')} onPress={() => void list.refetch()} /></View>
        : <Loader style={{ marginTop: t.space[8] }} color={t.colors.text} accessibilityLabel={tr('common.loading')} />
      ) : !items.length ? (
        <View style={{ alignItems: 'center', gap: t.space[4], paddingVertical: t.space[10] }}><Text tone="muted" center>{tr('memberVote.noneYet')}</Text><Button full={false} label={tr('memberVote.newVote')} onPress={() => router.push('/voting/new' as never)} /></View>
      ) : items.map((v) => {
        const draft = v.status === 'DRAFT';
        return (
          <Pressable key={v.id} onPress={() => router.push((draft ? `/voting/new?id=${v.id}` : `/voting/mine/${v.id}`) as never)} accessibilityRole="button" accessibilityLabel={`${v.title}, ${stateOf(v)}`} testID="your-vote" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[3], borderBottomWidth: 1, borderBottomColor: t.colors.border, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ width: 72, height: 72, borderRadius: 16, overflow: 'hidden' }}><VoteArt kind={v.kind} cover={v.coverImage} width={72} /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text weight="bold" numberOfLines={2}>{v.title}</Text><Text variant="caption" tone="muted">{stateOf(v)}</Text></View>
            <Text variant="label" weight="semibold" tone="muted">{tr(draft ? 'memberVote.continue' : 'memberVote.open')}</Text>
          </Pressable>
        );
      })}
    </Screen>
  );
}

/** One vote, for the member who made it: private totals, invite, change, close or cancel. */
export function ManageVoteScreen({ id }: { id: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const stateOf = useStateWords();
  const at = `/voting/mine/${encodeURIComponent(id)}`;
  const vote = useQuery({ queryKey: votingKeys.mineOne(id), queryFn: () => client.get<VoteDetail>(at) });
  const draft = vote.data?.status === 'DRAFT';
  const totals = useQuery({ queryKey: votingKeys.totals(id), queryFn: () => client.get<VoteTotals>(`${at}/results`), enabled: !!vote.data && !draft });
  const pull = usePullRefresh(() => Promise.all([vote.refetch(), totals.refetch()]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState(false);

  const act = async (ask: { title: string; body?: string; yes: string; red?: boolean }, run: () => Promise<unknown>, after?: () => void) => {
    if (!(await confirm({ title: ask.title, body: ask.body, confirmLabel: ask.yes, cancelLabel: tr('memberVote.notNow'), destructive: ask.red }))) return;
    setBusy(true);
    setError('');
    try {
      await run();
      after?.();
      void qc.invalidateQueries({ queryKey: ['voting'] });
    } catch (e) {
      setError(voteFailure(e, tr('memberVote.didNotWork')));
    } finally {
      setBusy(false);
    }
  };

  const header = <ScreenHeader variant="compact" title={tr('memberVote.manage')} back />;
  const v = vote.data;
  if (!v) {
    return (
      <Screen header={header}>
        {vote.isError ? <View style={{ gap: t.space[3] }}><Note bad>{voteFailure(vote.error, tr('memberVote.notOpened'))}</Note><Button variant="secondary" label={tr('common.retry')} onPress={() => void vote.refetch()} /></View> : <Loader style={{ marginTop: t.space[8] }} color={t.colors.text} accessibilityLabel={tr('common.loading')} />}
      </Screen>
    );
  }
  const n = totals.data;
  const cancelled = v.status === 'CANCELLED';
  const ended = cancelled || v.phase === 'CLOSED';
  const options = v.groups.flatMap((g) => g.options.filter((o) => !o.withdrawn || n?.counts[o.id!]).map((o) => ({ id: o.id!, name: o.name, photo: null, category: g.name || null })));
  const secret = cancelled || (!n?.final && v.results === 'HIDDEN_UNTIL_CLOSE');
  return (
    <Screen header={header} refresh={pull} testID="manage-vote">
      <View style={{ gap: t.space[4] }}>
        <VotePicture kind={v.kind} cover={v.coverImage} width={width} height={188}>
          <Text variant="title" style={{ color: t.colors.onImage }}>{v.title}</Text>
          <Text variant="label" style={{ color: t.colors.onImage }} testID="manage-state">{stateOf(v)}</Text>
        </VotePicture>
        {error ? <Note bad>{error}</Note> : null}
        {draft ? <Button label={tr('memberVote.continue')} onPress={() => router.push(`/voting/new?id=${v.id}` as never)} /> : (
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            {ended ? null : <Button grow label={tr('memberVote.invitePeople')} onPress={() => setInvite(true)} testID="manage-invite" />}
            <Button grow variant="secondary" label={tr('memberVote.openVote')} onPress={() => router.push(`/voting/${v.slug}` as never)} testID="manage-open" />
          </View>
        )}
        {n ? (
          <View testID="manage-totals" style={{ padding: t.space[4], gap: t.space[4], borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
            <View style={{ gap: 2 }}>
              <Text variant="heading" weight="bold" accessibilityRole="header">{tr(cancelled ? 'memberVote.beforeCancelled' : n.final ? 'memberVote.results' : 'memberVote.soFar')}</Text>
              <Text variant="caption" tone="muted">{[tr('memberVote.voters', { count: n.voters }), secret ? tr('memberVote.onlyYou') : null, tr('memberVote.neverWho')].filter(Boolean).join(' ')}</Text>
            </View>
            <VoteResults kind={v.kind} options={options} counts={n.counts} final={n.final && !cancelled} />
          </View>
        ) : totals.isError && !draft ? <Note bad>{voteFailure(totals.error, tr('memberVote.totalsFailed'))}</Note> : null}
        <View>
          {!draft && !ended ? <Action label={tr(v.locked ? 'memberVote.changePicture' : 'memberVote.changeTheVote')} onPress={() => router.push(`/voting/new?id=${v.id}` as never)} testID="manage-edit" /> : null}
          {!cancelled && (v.phase === 'OPEN' || v.phase === 'PAUSED') ? <Action disabled={busy} label={tr('memberVote.closeNow')} onPress={() => void act({ title: tr('memberVote.closeTitle'), body: tr('memberVote.noUndo'), yes: tr('memberVote.closeNow') }, () => client.post(`${at}/close`))} testID="manage-close" /> : null}
          {!draft && !ended ? <Action danger disabled={busy} label={tr('memberVote.cancelVote')} onPress={() => void act({ title: tr('memberVote.cancelTitle'), body: tr('memberVote.cancelBody'), yes: tr('memberVote.cancelVote'), red: true }, () => client.post(`${at}/cancel`))} testID="manage-cancel" /> : null}
          {draft ? <Action danger disabled={busy} label={tr('memberVote.deleteDraft')} onPress={() => void act({ title: tr('memberVote.deleteTitle'), yes: tr('memberVote.deleteDraft'), red: true }, () => client.delete(at), () => (router.canGoBack() ? router.back() : router.replace('/voting/mine' as never)))} testID="manage-delete" /> : null}
        </View>
      </View>
      <InviteSheet visible={invite} onClose={() => setInvite(false)} id={v.id} slug={v.slug} title={v.title} />
    </Screen>
  );
}
