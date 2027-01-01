import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { client } from '@/core/api';
import { useSession } from '@/core/session/SessionProvider';
import { Avatar, Button, HeroButton, Icon, IconButton, OfflineBanner, PANEL_LIFT, Sheet, StatusShade, Text, useTheme } from '@/ui';
import { PullRefresh } from '@/ui/PullRefresh';
import { statusColours } from '@/ui/statusColours';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { groupsOf, voteFailure, voteTime, votingKeys, type CampaignData, type Candidate } from './data';
import { Action, InviteBody, Note, ReportBody, Ring, Rows, Steps, VoteArt, VoteResults } from './memberParts';
import { forgetVote, keepVote, keptVote } from './pendingVote';

type Open = { is: 'invite' | 'menu' } | { is: 'about'; option: Candidate } | { is: 'report'; type: 'VOTE' | 'VOTE_CANDIDATE'; id: string; name: string };

/**
 * A vote made by a member, as on the website: one role, category or question at a time, a check, then every
 * choice is sent together. Anyone can read it and choose. Somebody without an account is taken to sign in and
 * back here, with their choices kept on the phone; nothing is sent until they press the button themselves.
 */
export function MemberVoteScreen({ slug, data, refetch }: { slug: string; data: CampaignData; refetch: () => Promise<unknown> }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const member = useSession().status === 'signedIn';
  const pull = usePullRefresh(refetch);
  const scroll = useRef<ScrollViewInstance>(null);

  const c = data.campaign;
  const kind = c.kind ?? 'QUESTION';
  const options = data.candidates;
  const groups = useMemo(() => groupsOf(options), [options]);
  const many = groups.length > 1;
  const viewer = data.viewer;
  const mine = viewer?.votedFor ?? [];
  const voted = mine.length > 0;

  // Back from signing in: a name that left the vote since then has to be chosen again.
  const [kept] = useState(() => {
    const was = keptVote(slug);
    return was ? Object.fromEntries(Object.entries(was).filter(([group, id]) => options.some((o) => o.id === id && (o.category ?? '') === group))) : null;
  });
  const back = !!kept && Object.keys(kept).length > 0;
  const [pick, setPick] = useState<Record<string, string>>(kept ?? {});
  const [at, setAt] = useState(back && member && many ? groups.length : 0);
  const [changing, setChanging] = useState(back && member && voted);
  const [waiting, setWaiting] = useState(back && member);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [sheet, setSheet] = useState<Open | null>(null);
  // The sheet keeps its words while it slides away.
  const last = useRef<Open | null>(null);
  if (sheet) last.current = sheet;
  const shown = sheet ?? last.current;

  const voided = (viewer?.cancelled ?? []).length > 0;
  const open = c.phase === 'OPEN' && !c.cancelled;
  const choosing = open && !voided && (!voted || changing) && !(viewer && !viewer.eligible);
  const checking = many && at >= groups.length;
  const group = groups[Math.min(at, groups.length - 1)];
  const chosen = Object.values(pick).filter((id) => options.some((o) => o.id === id));
  const nameOf = (id?: string) => options.find((o) => o.id === id)?.name;
  const what = { kind: tr(`memberVote.group.${kind}`), at: Math.min(at + 1, groups.length), of: groups.length };
  const step = (n: number) => {
    setAt(n);
    scroll.current?.scrollTo({ y: many ? 200 : 0, animated: false });
  };

  const choose = (name: string, id: string) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setPick({ ...pick, [name]: id });
    setError('');
  };
  const change = () => {
    setPick(Object.fromEntries(options.filter((o) => mine.includes(o.id)).map((o) => [o.category ?? '', o.id])));
    setChanging(true);
    setAt(0);
    setError('');
  };
  const toAccount = (join?: boolean) => {
    setSheet(null);
    keepVote(slug, pick);
    router.replace('/(auth)');
    if (join) router.push('/(auth)/sign-up');
  };
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await client.put<{ choices: string[] }>(`/voting/${encodeURIComponent(slug)}/ballot`, { choices: chosen });
      forgetVote();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      qc.setQueryData<CampaignData>(votingKeys.campaign(slug), (cur) => (cur ? { ...cur, viewer: { ...(cur.viewer ?? { eligible: true, problem: null, remaining: null }), votedFor: r.choices, votesCast: r.choices.length } } : cur));
      setSent(true);
      setChanging(false);
      setWaiting(false);
      step(0);
    } catch (e) {
      setError(voteFailure(e, tr('memberVote.voteFailed')));
    } finally {
      setBusy(false);
      // The totals, or what changed meanwhile, always come from the server.
      void qc.invalidateQueries({ queryKey: votingKeys.campaign(slug) });
    }
  };
  useEffect(() => {
    if (!member) setWaiting(false);
  }, [member]);

  const phase = c.cancelled ? statusColours(t, 'danger') : statusColours(t, c.phase === 'OPEN' ? 'success' : 'muted');
  const when = c.cancelled ? null : tr(c.phase === 'UPCOMING' ? 'voting.opens' : c.phase === 'CLOSED' ? 'voting.closed' : 'voting.closes', { when: voteTime(c.phase === 'UPCOMING' ? c.opensAt : c.closesAt) });

  const sendOrJoin = member ? (
    <Button size="lg" loading={busy} disabled={!chosen.length} onPress={() => void send()} label={!chosen.length ? tr('voting.chooseOne') : many ? tr('memberVote.sendVotes') : tr('voting.voteFor', { name: nameOf(chosen[0]) })} testID="vote-send" />
  ) : (
    <View style={{ gap: t.space[3] }} testID="vote-join">
      <Text>{tr('memberVote.needAccount')}</Text>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Button grow label={tr('memberVote.join')} disabled={!chosen.length} onPress={() => toAccount(true)} testID="vote-sign-up" />
        <Button grow variant="secondary" label={tr('auth.signIn')} disabled={!chosen.length} onPress={() => toAccount()} testID="vote-sign-in" />
      </View>
    </View>
  );

  const title = shown?.is === 'invite' ? tr('memberVote.invitePeople') : shown?.is === 'about' ? shown.option.name : shown?.is === 'report' ? (shown.type === 'VOTE' ? tr('memberVote.reportVote') : tr('memberVote.reportName', { name: shown.name })) : tr('memberVote.more');
  const close = () => setSheet(null);

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="member-vote">
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ height: 264, overflow: 'hidden', backgroundColor: t.colors.header }}><VoteArt kind={kind} cover={c.coverImage} width={width} /></View>
        <View style={{ flexGrow: 1, marginTop: -PANEL_LIFT, borderTopLeftRadius: PANEL_LIFT, borderTopRightRadius: PANEL_LIFT, backgroundColor: t.colors.background, padding: t.space[4], paddingBottom: t.space[10], gap: t.space[5] }}>
          <View style={{ gap: t.space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <View testID="voting-phase" style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: phase.bg }}><Text variant="caption" weight="bold" style={{ color: phase.fg }}>{c.cancelled ? tr('memberVote.cancelled') : tr(`voting.phase.${c.phase}`)}</Text></View>
              <View style={{ flex: 1 }} />
              {!c.cancelled && c.phase !== 'CLOSED' ? <Button full={false} size="sm" shape="pill" variant="secondary" label={tr('memberVote.invite')} onPress={() => setSheet({ is: 'invite' })} testID="vote-invite" /> : null}
              <IconButton icon="ellipsis" label={tr('memberVote.more')} onPress={() => setSheet({ is: 'menu' })} testID="vote-menu" />
            </View>
            <Text variant="title" accessibilityRole="header">{c.title}</Text>
            <Text tone="muted">{[tr('memberVote.by', { name: c.organiserName }), when].filter(Boolean).join('. ')}</Text>
            {c.description ? <Text>{c.description}</Text> : null}
          </View>

          {c.cancelled ? <Note testID="vote-cancelled">{tr('memberVote.cancelledNote')}</Note> : null}
          {!c.cancelled && c.phase === 'PAUSED' ? <Note>{tr('memberVote.pausedNote')}</Note> : null}
          {open && viewer && !viewer.eligible && viewer.problem ? <Note>{viewer.problem}</Note> : null}
          {open && voided ? <Note>{tr('memberVote.voidedNote')}</Note> : null}

          {sent && open && !choosing ? (
            <View testID="vote-done" accessible accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: t.space[3], padding: t.space[5], borderRadius: 18, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
              <View style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.success }}><Icon name="check" size={30} strokeWidth={3} color={t.colors.onStatus} /></View>
              <Text variant="heading" weight="bold" center>{tr(many ? 'memberVote.votesIn' : 'memberVote.voteIn')}</Text>
              <Text center tone="muted">{tr(many ? 'memberVote.votesInBody' : 'memberVote.voteInBody', { when: voteTime(c.closesAt) })}</Text>
            </View>
          ) : null}

          {choosing && group && !checking ? (
            <View style={{ gap: t.space[3] }}>
              {many ? <><Steps at={at} of={groups.length + 1} label={tr('memberVote.groupOf', what)} /><Text variant="caption" tone="muted">{tr('memberVote.groupOf', what)}</Text></> : null}
              {group.name ? <Text variant="title" accessibilityRole="header">{group.name}</Text> : null}
              <View accessibilityRole="radiogroup" accessibilityLabel={group.name || c.title} style={{ gap: t.space[2] }}>
                {group.options.map((o) => {
                  const on = pick[group.name] === o.id;
                  return (
                    <View key={o.id} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? t.colors.text : t.colors.border, backgroundColor: t.colors.surface }}>
                      <Pressable onPress={() => choose(group.name, o.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={[o.name, o.bio].filter(Boolean).join(', ')} testID="vote-option" style={{ flex: 1, minWidth: 0, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingLeft: t.space[3], paddingVertical: t.space[2] }}>
                        {kind !== 'QUESTION' ? <Avatar uri={o.photo} name={o.name} size={48} /> : null}
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text weight="bold">{o.name}</Text>
                          {o.bio ? <Text variant="caption" tone="muted" numberOfLines={2}>{o.bio}</Text> : null}
                        </View>
                        <Ring on={on} />
                      </Pressable>
                      <IconButton icon="ellipsis" label={tr('voting.profileOf', { name: o.name })} onPress={() => setSheet({ is: 'about', option: o })} testID="vote-about" />
                    </View>
                  );
                })}
              </View>
              {many ? (
                <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                  <Button grow variant="secondary" label={tr('memberVote.skip')} onPress={() => { const { [group.name]: _, ...rest } = pick; setPick(rest); step(at + 1); }} testID="vote-skip" />
                  <Button grow label={tr('memberVote.next')} disabled={!pick[group.name]} onPress={() => step(at + 1)} testID="vote-next" />
                </View>
              ) : sendOrJoin}
              {many && at > 0 ? <Button full={false} variant="ghost" label={tr('memberVote.backTo', { name: groups[at - 1]!.name })} onPress={() => step(at - 1)} testID="vote-back" /> : null}
            </View>
          ) : null}

          {choosing && checking ? (
            <View style={{ gap: t.space[3] }} testID="vote-check">
              <Steps at={groups.length} of={groups.length + 1} label={tr('memberVote.check')} />
              <Text variant="title" accessibilityRole="header">{tr('memberVote.check')}</Text>
              <Rows>
                {groups.map((g, i) => {
                  const name = nameOf(pick[g.name]) ?? tr(g.options.some((o) => mine.includes(o.id)) ? 'memberVote.stays' : 'memberVote.noVote');
                  return (
                    <Pressable key={g.name} onPress={() => step(i)} accessibilityRole="button" accessibilityLabel={`${g.name}, ${name}, ${tr('memberVote.change')}`} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[2] }}>
                      <View style={{ flex: 1, minWidth: 0 }}><Text variant="caption" tone="muted">{g.name}</Text><Text weight="bold">{name}</Text></View>
                      <Text variant="label" tone="muted" weight="semibold">{tr('memberVote.change')}</Text>
                    </Pressable>
                  );
                })}
              </Rows>
              {sendOrJoin}
            </View>
          ) : null}
          {choosing && waiting ? <Note testID="vote-waiting">{tr(many ? 'memberVote.notSentMany' : 'memberVote.notSent')}</Note> : null}
          {error ? <Note bad testID="vote-error">{error}</Note> : null}
          {changing ? <Button full={false} variant="ghost" label={tr('memberVote.keep')} onPress={() => { setChanging(false); setWaiting(false); setError(''); forgetVote(); }} testID="vote-keep" /> : null}

          {open && voted && !changing ? (
            <View style={{ gap: t.space[3] }} testID="vote-mine">
              <Rows>
                {groups.map((g) => (
                  <View key={g.name} style={{ paddingHorizontal: t.space[4], paddingVertical: t.space[3] }}>
                    <Text variant="caption" tone="muted">{g.name || tr('memberVote.votedFor')}</Text>
                    <Text weight="bold">{g.options.find((o) => mine.includes(o.id))?.name ?? tr('memberVote.noVote')}</Text>
                  </View>
                ))}
              </Rows>
              {voided ? null : <Button variant="secondary" label={tr(many ? 'memberVote.changeMany' : 'memberVote.changeMine')} onPress={change} testID="vote-change" />}
            </View>
          ) : null}

          {!choosing && !(open && voted) && !c.cancelled && data.results.state === 'HIDDEN' ? groups.map((g) => (
            <View key={g.name}>
              {g.name ? <Text variant="heading" weight="bold" accessibilityRole="header">{g.name}</Text> : null}
              {g.options.map((o) => (
                <Pressable key={o.id} onPress={() => setSheet({ is: 'about', option: o })} accessibilityRole="button" accessibilityLabel={o.name} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
                  {kind !== 'QUESTION' ? <Avatar uri={o.photo} name={o.name} size={40} /> : null}
                  <View style={{ flex: 1, minWidth: 0 }}><Text weight="semibold">{o.name}</Text>{o.bio ? <Text variant="caption" tone="muted" numberOfLines={1}>{o.bio}</Text> : null}</View>
                </Pressable>
              ))}
            </View>
          )) : null}
          {data.results.state !== 'HIDDEN' && (data.results.state === 'FINAL' || !choosing || voted) ? (
            <View style={{ gap: t.space[3] }}>
              <Text variant="title" accessibilityRole="header">{tr(data.results.state === 'FINAL' ? 'memberVote.results' : 'memberVote.soFar')}</Text>
              <VoteResults kind={kind} options={options} counts={data.results.counts} final={data.results.state === 'FINAL'} mine={mine} />
            </View>
          ) : null}

          <View style={{ gap: t.space[2], borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: t.space[4] }}>
            {c.phase !== 'CLOSED' && !c.cancelled ? <><Text variant="caption" tone="muted" testID="voting-rule">{c.rules}</Text>{c.privacyNote ? <Text variant="caption" tone="muted" testID="vote-privacy">{c.privacyNote}</Text> : null}</> : null}
            <Text variant="caption" tone="muted">{c.disclaimer}</Text>
          </View>
        </View>
      </ScrollView>
      <StatusShade />
      <SafeAreaView edges={['top']} style={{ position: 'absolute', left: 0, right: 0, top: 0, pointerEvents: 'box-none' }}>
        <OfflineBanner />
        <View style={{ padding: t.space[3], alignItems: 'flex-start', pointerEvents: 'box-none' }}><HeroButton icon="chevron-left" label={tr('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} testID="back-button" /></View>
      </SafeAreaView>

      <Sheet visible={!!sheet} onClose={close} title={title} keyboard testID="vote-sheet">
        {shown?.is === 'invite' ? <InviteBody id={c.id} slug={slug} title={c.title} member={member} onSignIn={() => toAccount()} /> : null}
        {shown?.is === 'menu' ? (
          <View>
            {viewer?.isCreator ? <Action label={tr('memberVote.manageThis')} onPress={() => { close(); router.push(`/voting/mine/${c.id}` as never); }} testID="vote-manage" /> : null}
            <Action label={tr('memberVote.shareOrCopy')} onPress={() => setSheet({ is: 'invite' })} />
            {!member ? <Action danger label={tr('memberVote.signInToReport')} onPress={() => toAccount()} /> : !viewer?.isCreator ? <Action danger label={tr('memberVote.reportVote')} onPress={() => setSheet({ is: 'report', type: 'VOTE', id: c.id, name: c.title })} testID="vote-report" /> : null}
          </View>
        ) : null}
        {shown?.is === 'about' ? (
          <View style={{ gap: t.space[4] }}>
            {kind !== 'QUESTION' ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}><Avatar uri={shown.option.photo} name={shown.option.name} size={96} /><Text tone="muted" style={{ flex: 1 }}>{shown.option.category ?? ''}</Text></View> : null}
            {shown.option.bio ? <Text>{shown.option.bio}</Text> : null}
            {member && shown.option.username ? <Button variant="secondary" label={tr('memberVote.seeProfile')} onPress={() => { close(); router.push(`/members/${shown.option.username}` as never); }} testID="vote-profile" /> : null}
            <Action danger label={member ? tr(kind === 'QUESTION' ? 'memberVote.reportAnswer' : 'memberVote.reportThisName') : tr('memberVote.signInToReport')} onPress={() => (member ? setSheet({ is: 'report', type: 'VOTE_CANDIDATE', id: shown.option.id, name: shown.option.name }) : toAccount())} testID="vote-report-name" />
          </View>
        ) : null}
        {shown?.is === 'report' ? <ReportBody key={shown.id} target={shown} onClose={close} /> : null}
      </Sheet>
    </View>
  );
}
