import { ApiError } from '@enhakkore/api-client';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { sized } from '@/core/images';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, View } from 'react-native';
import Animated, { LinearTransition, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { useSession } from '@/core/session/SessionProvider';
import { AnimatedCounter, Button, Card, FootBar, Icon, IconButton, OfflineBanner, ScreenHeader, SearchField, Text, useReducedMotion, useTheme } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Sheet } from '../host/parts';
import { filterCandidates, longDate, resultsLabel, share as shareOf, shortDate, standing, useCampaign, useCastVote, viewerLine, voteBlock, type Candidate, type Msg } from './data';
import { MemberVoteScreen } from './MemberVoteScreen';
import { keepVote } from './pendingVote';
import { usePhaseColors } from './VotingList';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** How long a bar grows and a row takes to change places. */
const MOVE = 420;

/**
 * A voting campaign: rules first, fast candidate search, profile, confirm.
 * A vote only shows as counted once the server has recorded it, and totals
 * appear only when the organiser's results setting allows.
 */
export function CampaignScreen({ slug }: { slug: string }) {
  const query = useCampaign(slug);
  const { status } = useSession();
  // Who asks changes the answer (their choices, whose photo they may see), so a new sign-in asks again.
  const asked = useRef(status);
  const { refetch } = query;
  useEffect(() => {
    if (asked.current !== status) void refetch();
    asked.current = status;
  }, [status, refetch]);
  if (query.data?.campaign.byMember) return <MemberVoteScreen slug={slug} data={query.data} refetch={query.refetch} />;
  return <TeamCampaign slug={slug} query={query} />;
}

/** A campaign run by our team or an approved organisation. */
function TeamCampaign({ slug, query }: { slug: string; query: ReturnType<typeof useCampaign> }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { status } = useSession();
  const cast = useCastVote(slug);
  const phaseColors = usePhaseColors();
  const [looking, setLooking] = useState(false);
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [open, setOpen] = useState<Candidate | null>(null);
  const [confirm, setConfirm] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; number: string; at: string } | null>(null);

  const data = query.data;
  const pull = usePullRefresh(query.refetch);
  // Places come from the whole list, so a search never changes them.
  const table = useMemo(() => (data ? standing(data.candidates, data.results) : null), [data]);
  const list = useMemo(() => filterCandidates(table?.order ?? data?.candidates ?? [], search), [table, data?.candidates, search]);
  const webUrl = `${WEBSITE_URL}/voting/${slug}`;
  const say = (m: Msg) => m.text ?? tr(m.key, { ...m.params, ...(m.params?.when ? { when: m.key.includes('final') ? shortDate(String(m.params.when)) : longDate(String(m.params.when)) } : {}) });
  const signedIn = status === 'signedIn';
  /** To sign in, and back to this campaign. */
  const toSignIn = () => {
    setOpen(null);
    keepVote(slug, {});
    router.replace('/(auth)');
  };

  if (!data) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <ScreenHeader variant="compact" title={tr('voting.tab')} back />
        {query.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{query.error instanceof ApiError && query.error.status === 404 ? tr('voting.notFound') : tr('voting.loadError')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const c = data.campaign;
  const viewer = data.viewer;
  const label = resultsLabel(data.results);
  const colors = phaseColors(c.phase);
  const shareCampaign = () => void Share.share({ message: `${tr('voting.shareText', { title: c.title })}\n${webUrl}`, url: webUrl, title: c.title });

  const submit = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await cast(confirm.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setDone({ name: r.candidate.name, number: r.candidate.number, at: r.at });
      setConfirm(null);
      setOpen(null);
      setChosen(null);
    } catch (e) {
      setError(e instanceof ApiError && !e.isNetwork ? e.message : tr('voting.notRecorded'));
    } finally {
      setBusy(false);
    }
  };

  const pick = data.candidates.find((x) => x.id === chosen && !voteBlock(c, viewer, x.id)) ?? null;
  // Nothing left to choose: say why in the bar instead of a button that cannot work.
  const stopped = data.candidates.length ? data.candidates.map((x) => voteBlock(c, viewer, x.id)) : [];
  const allStopped = stopped.length > 0 && stopped.every(Boolean) ? stopped[0]! : null;
  const vote = (x: Candidate) => {
    setError(null);
    setConfirm(x);
  };
  const choose = (x: Candidate) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setDone(null);
    setChosen((cur) => (cur === x.id ? null : x.id));
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="voting-campaign">
      <OfflineBanner />
      <ScreenHeader
        variant="compact"
        title={tr('voting.tab')}
        back
        actions={
          <>
            <IconButton icon={looking ? 'x' : 'search'} label={looking ? tr('common.close') : tr('voting.searchCandidates')} onPress={() => { setLooking(!looking); setSearch(''); }} testID="voting-search-toggle" />
            <IconButton icon="share-2" label={tr('common.share')} onPress={shareCampaign} testID="voting-share" />
          </>
        }
      />
      {looking ? <SearchField value={search} onChangeText={setSearch} placeholder={tr('voting.searchCandidates')} autoFocus autoCorrect={false} returnKeyType="search" testID="voting-candidate-search" style={{ marginHorizontal: t.space[4], marginBottom: t.space[2] }} /> : null}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[1], paddingBottom: 140, gap: t.space[4] }}
        refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
      >
        {looking && search.trim() ? null : (
          <>
            {c.coverImage ? <Image source={{ uri: sized(c.coverImage, 430) }} style={{ aspectRatio: 2.2, borderRadius: 16, backgroundColor: t.colors.surfaceRaised }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
            <View style={{ gap: t.space[2] }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <Pill bg={colors.bg} fg={colors.fg} text={tr(`voting.phase.${c.phase}`)} testID="voting-phase" />
                <Text variant="caption" tone="muted">{[c.category, c.country?.name].filter(Boolean).join(', ')}</Text>
              </View>
              <Text variant="title" accessibilityRole="header">{c.title}</Text>
              <Text tone="muted">{tr('voting.by', { name: c.organiserName })}</Text>
              {c.summary ? <Text>{c.summary}</Text> : null}
              <Text weight="semibold" testID="voting-rule">{c.ruleText}</Text>
              {viewer && c.phase === 'OPEN' ? <Text testID="voting-viewer" tone={viewer.eligible ? 'muted' : 'danger'}>{say(viewerLine(c, viewer))}</Text> : null}
              {!signedIn && c.phase === 'OPEN' ? <Text tone="muted">{tr('voting.signInToVote')}</Text> : null}
            </View>
          </>
        )}

        <View style={{ gap: t.space[2] }}>
          <Text variant="heading" weight="bold" accessibilityRole="header">{tr('voting.candidatesTitle', { count: data.candidates.length })}</Text>
          {label ? <Text variant="caption" tone="muted" testID="voting-results-label">{say(label)}</Text> : null}
          {data.results.state === 'HIDDEN' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Icon name="eye-off" size={16} color={t.colors.textMuted} />
              <Text variant="caption" tone="muted" testID="voting-results-hidden" style={{ flex: 1 }}>{data.results.reason}</Text>
            </View>
          ) : null}
          <View testID="voting-candidates" style={{ gap: t.space[2] }}>
            {list.map((x) => (
              <CandidateRow
                key={x.id}
                c={x}
                place={table?.place.get(x.id) ?? null}
                votes={table ? (shareOf(data.results, x.id)?.votes ?? 0) : null}
                most={table?.most ?? 0}
                mine={!!viewer?.votedFor.includes(x.id)}
                chosen={pick?.id === x.id}
                onChoose={signedIn && !voteBlock(c, viewer, x.id) ? () => choose(x) : undefined}
                onOpen={() => setOpen(x)}
              />
            ))}
            {list.length === 0 ? <Text tone="muted" style={{ paddingVertical: t.space[5], textAlign: 'center' }}>{tr('voting.noMatch', { q: search })}</Text> : null}
          </View>
        </View>

        {looking && search.trim() ? null : (
          <>
            <View style={{ gap: t.space[3], padding: t.space[4], borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
              <Fact label={tr('voting.opensLabel')} value={longDate(c.opensAt)} />
              <Fact label={tr('voting.closesLabel')} value={longDate(c.closesAt)} />
              <Fact label={tr('voting.whoCanVote')} value={c.eligibility.join(', ')} />
            </View>
            <Words title={tr('voting.about')}><Text tone="muted">{c.description}</Text></Words>
            <Words title={tr('voting.rules')}><Text tone="muted">{c.rules}</Text></Words>
            <Words title={tr('voting.howTo')}>{[1, 2, 3, 4].map((n) => <Text key={n} tone="muted">{`${n}. ${tr(n === 2 ? 'voting.stepChoose' : `voting.step${n}`)}`}</Text>)}</Words>
            <Text variant="caption" tone="muted" testID="voting-disclaimer">{c.disclaimer}</Text>
          </>
        )}
      </ScrollView>

      {done ? (
        <FootBar testID="voting-done">
          <View style={{ flex: 1, gap: t.space[3] }}>
            <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
              <Tick />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text weight="bold">{tr('voting.doneTitle')}</Text>
                <Text variant="caption" tone="muted" numberOfLines={2}>{[done.name, tr('voting.number', { number: done.number }), shortDate(done.at)].join(', ')}</Text>
              </View>
            </View>
            <Button label={tr('voting.shareCampaign')} icon="share-2" variant="secondary" onPress={shareCampaign} />
          </View>
        </FootBar>
      ) : allStopped ? (
        <FootBar testID="voting-stopped"><Text weight="semibold" center style={{ flex: 1, paddingVertical: t.space[2] }}>{say(allStopped)}</Text></FootBar>
      ) : data.candidates.length ? (
        <FootBar testID="voting-bar">
          <View style={{ flex: 1 }}>
            {signedIn ? (
              <Button label={pick ? tr('voting.voteFor', { name: pick.name }) : tr('voting.chooseOne')} disabled={!pick} onPress={() => pick && vote(pick)} testID="voting-cast" />
            ) : (
              <Button label={tr('voting.signInButton')} onPress={toSignIn} testID="voting-cast" />
            )}
          </View>
        </FootBar>
      ) : null}

      <Sheet visible={!!open && !confirm} title={open?.name ?? ''} onClose={() => setOpen(null)} testID="voting-candidate-sheet">
        {open ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Avatar c={open} size={80} />
              <View style={{ flex: 1 }}>
                <Text variant="caption" weight="bold" tone="muted" >{[tr('voting.number', { number: open.number }), open.category].filter(Boolean).join(', ')}</Text>
                <Text variant="title">{open.name}</Text>
              </View>
            </View>
            {open.bio ? <Text tone="muted">{open.bio}</Text> : null}
            {Object.entries(open.details).length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {Object.entries(open.details).map(([k, v]) => (
                  <View key={k} style={{ width: '48%', padding: t.space[2], borderRadius: 12, backgroundColor: t.colors.surfaceRaised }}>
                    <Text variant="caption" tone="muted" weight="bold">{k}</Text>
                    <Text weight="semibold">{v}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {(() => {
              const block = voteBlock(c, viewer, open.id);
              if (block) {
                return (
                  <View testID="voting-blocked" style={{ padding: t.space[3], borderRadius: 12, backgroundColor: t.colors.surfaceRaised }}>
                    <Text weight="semibold" style={{ textAlign: 'center' }}>{say(block)}</Text>
                  </View>
                );
              }
              return signedIn ? (
                <Button label={tr('voting.voteFor', { name: open.name })} onPress={() => vote(open)} testID="voting-vote" />
              ) : (
                <Button label={tr('voting.signInButton')} onPress={toSignIn} testID="voting-vote" />
              );
            })()}
          </>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!confirm}
        title={tr('voting.confirmTitle')}
        onClose={() => !busy && setConfirm(null)}
        testID="voting-confirm-sheet"
        footer={
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <View style={{ flex: 1 }}><Button label={tr('common.cancel')} variant="dangerText" onPress={() => setConfirm(null)} disabled={busy} /></View>
            <View style={{ flex: 1 }}><Button label={busy ? tr('voting.submitting') : tr('voting.confirm')} onPress={() => void submit()} loading={busy} testID="voting-confirm" /></View>
          </View>
        }
      >
        {confirm ? (
          <>
            <Text>{tr('voting.confirmBody', { name: confirm.name, number: confirm.number, title: c.title })}</Text>
            <Text variant="caption" tone="muted">{`${c.ruleText} ${tr('voting.final')}`}</Text>
            {error ? <View testID="voting-error" style={{ padding: t.space[3], borderRadius: 12, backgroundColor: t.colors.dangerSurface }}><Text tone="danger" weight="semibold" accessibilityRole="alert">{error}</Text></View> : null}
          </>
        ) : null}
      </Sheet>

    </SafeAreaView>
  );
}

/** The green tick: only for a vote the server has recorded. */
function Tick({ size = 28 }: { size?: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.success }}>
      <Icon name="check" size={Math.round(size * 0.62)} strokeWidth={3} color={t.colors.onStatus} />
    </View>
  );
}

/** One candidate: place, picture, name, votes, and a quiet bar behind it all. Tapping chooses; when there is nothing to choose it opens the profile. */
function CandidateRow({ c, place, votes, most, mine, chosen, onChoose, onOpen }: { c: Candidate; place: number | null; votes: number | null; most: number; mine: boolean; chosen: boolean; onChoose?: () => void; onOpen: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const reduce = useReducedMotion();
  const part = votes !== null && most > 0 ? votes / most : 0;
  const width = useSharedValue(part);
  useEffect(() => {
    width.value = reduce ? part : withTiming(part, { duration: MOVE });
  }, [part, reduce, width]);
  const bar = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));
  const more = !!onChoose && (!!c.bio || Object.keys(c.details).length > 0);
  const under = [tr('voting.number', { number: c.number }), c.category].filter(Boolean).join(', ');
  const spoken = [place ? tr('voting.place', { place }) : null, c.name, under, votes !== null ? tr('voting.votes', { count: votes }) : null, mine ? tr('voting.yourVote') : null].filter(Boolean).join(', ');
  return (
    <Animated.View layout={LinearTransition.duration(MOVE).reduceMotion(ReduceMotion.System)} style={{ flexDirection: 'row', borderRadius: 16, borderWidth: chosen ? 2 : 1, borderColor: chosen ? t.colors.text : t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }}>
      {votes !== null ? <Animated.View aria-hidden testID="voting-row-bar" style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: t.colors.surfaceRaised }, bar]} /> : null}
      <Pressable
        onPress={onChoose ?? onOpen}
        accessibilityRole={onChoose ? 'radio' : 'button'}
        accessibilityState={onChoose ? { checked: chosen } : undefined}
        accessibilityLabel={spoken}
        testID="voting-candidate"
        style={{ flex: 1, minWidth: 0, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: chosen ? 11 : 12 }}
      >
        {place ? <Text variant="title" weight="bold" tabular center maxFontSizeMultiplier={1.2} style={{ minWidth: 28 }}>{place}</Text> : null}
        <Avatar c={c} size={48} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text weight="bold" numberOfLines={2}>{c.name}</Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>{under}</Text>
          {mine ? <Text variant="caption" weight="bold" tone="success">{tr('voting.yourVote')}</Text> : null}
        </View>
        {votes !== null ? <AnimatedCounter value={votes} variant="heading" format={(n) => Math.round(n).toLocaleString('en-GB')} accessibilityLabel={tr('voting.votes', { count: votes })} /> : null}
        {mine ? <View testID="voting-mine"><Tick size={24} /></View> : null}
        {onChoose ? (
          <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: chosen ? t.colors.primary : t.colors.borderStrong, backgroundColor: chosen ? t.colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            {chosen ? <Icon name="check" size={14} strokeWidth={3} color={t.colors.onPrimary} /> : null}
          </View>
        ) : mine ? null : <Icon name="chevron-right" size={18} color={t.colors.textMuted} />}
      </Pressable>
      {more ? <View style={{ justifyContent: 'center', paddingRight: 4 }}><IconButton icon="info" label={tr('voting.profileOf', { name: c.name })} onPress={onOpen} testID="voting-candidate-info" /></View> : null}
    </Animated.View>
  );
}

function Pill({ bg, fg, text, testID }: { bg: string; fg: string; text: string; testID?: string }) {
  return (
    <View testID={testID} style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: bg }}>
      <Text variant="caption" weight="bold" style={{ color: fg }}>{text}</Text>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text variant="caption" tone="muted">{label}</Text>
      <Text weight="semibold">{value}</Text>
    </View>
  );
}

function Words({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="heading" weight="bold" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

function Avatar({ c, size }: { c: Candidate; size: number }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 4, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
      {c.photo ? <Image source={{ uri: sized(c.photo, size) }} style={{ width: size, height: size }} contentFit="cover" recyclingKey={c.id} /> : <Text weight="bold" tone="muted" style={{ fontSize: size / 2.6 }}>{c.name.slice(0, 1)}</Text>}
    </View>
  );
}
