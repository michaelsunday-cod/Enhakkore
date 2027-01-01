import { VOTE_KINDS, VOTE_LIMITS, voteDatesProblem, voteGroupsProblem, type VoteKind } from '@enhakkore/shared';
import { ApiError } from '@enhakkore/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Pressable, ScrollView, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { client } from '@/core/api';
import { Avatar, Button, Finish, Icon, IconButton, OfflineBanner, PressableScale, ScreenHeader, Sheet, Text, TextField, useConfirm, useTheme } from '@/ui';
import { Loader } from '@/ui/Loader';
import { pageStretch } from '@/ui/PullRefresh';
import { pickAndUpload } from '../host/BuilderScreen';
import { DayStrip, Pill } from '../host/parts';
import { TIMES, TimeInput } from '../host/sheets';
import { voteFailure, voteTime, votingKeys, type MyVote, type VoteDetail } from './data';
import { Action, FindMember, InviteSheet, Note, Ring, Rows, Steps, VoteArt, VotePicture } from './memberParts';

type Option = { name: string; about: string; username: string | null };
type Group = { name: string; options: Option[] };
type Moment = { d: string; t: string };

const pad = (n: number) => String(n).padStart(2, '0');
const split = (x: Date): Moment => ({ d: `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`, t: `${pad(x.getHours())}:${pad(x.getMinutes())}` });
const join = (m: Moment) => new Date(`${m.d}T${m.t}:00`);
const weekOn = (): Moment => ({ ...split(new Date(Date.now() + 7 * 86_400_000)), t: '20:00' });
const CHECK = 4;

/**
 * New vote, and changing one before anybody votes, in the website's five steps. Each step is saved as a
 * draft when it is finished, and nothing is public before Publish.
 */
export function VoteMakerScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const from = useLocalSearchParams<{ id?: string }>().id ?? null;
  const scroll = useRef<ScrollViewInstance>(null);
  const [id, setId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  /** Came from the check page: go back there. */
  const [back, setBack] = useState(false);
  const [kind, setKind] = useState<VoteKind | null>(null);
  const [f, setF] = useState({ title: '', about: '', cover: '', opens: null as Moment | null, closes: weekOn(), results: 'HIDDEN_UNTIL_CLOSE' as 'HIDDEN_UNTIL_CLOSE' | 'LIVE' });
  const [groups, setGroups] = useState<Group[]>([]);
  const [live, setLive] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(!from);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [when, setWhen] = useState<'opens' | 'closes' | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  /** The group being named or changed: its place, or 'new'. */
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [done, setDone] = useState<MyVote | null>(null);
  const [invite, setInvite] = useState(false);

  const set = (p: Partial<typeof f>) => {
    setF((x) => ({ ...x, ...p }));
    setError('');
  };
  const say = (key: string) => tr(`memberVote.kinds.${kind}.${key}`);

  useEffect(() => {
    if (!from) return;
    let here = true;
    setError('');
    client.get<VoteDetail>(`/voting/mine/${encodeURIComponent(from)}`).then((v) => {
      if (!here) return;
      const soon = new Date();
      setId(v.id);
      setKind(v.kind);
      setLive(v.status !== 'DRAFT');
      setLocked(v.locked);
      setF({ title: v.title, about: v.about, cover: v.coverImage ?? '', opens: new Date(v.opensAt) > soon ? split(new Date(v.opensAt)) : null, closes: new Date(v.closesAt) > soon ? split(new Date(v.closesAt)) : weekOn(), results: v.results });
      setGroups(v.groups.map((g) => ({ name: g.name, options: g.options.filter((o) => !o.withdrawn).map((o) => ({ name: o.name, about: o.about, username: o.username })) })));
      setStep(v.locked || !v.groups.length ? 1 : CHECK);
      setReady(true);
    }).catch((e) => { if (here) setError(voteFailure(e, tr('memberVote.notOpened'))); });
    return () => { here = false; };
  }, [from, tries, tr]);
  useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [step]);

  const choose = async (next: VoteKind) => {
    if (id && next !== kind) {
      if (!(await confirm({ title: tr('memberVote.startAgain'), body: tr('memberVote.startAgainBody'), confirmLabel: tr('memberVote.startAgainYes'), destructive: true }))) return;
      try {
        await client.delete(`/voting/mine/${id}`);
      } catch (e) {
        return setError(voteFailure(e, tr('memberVote.didNotWork')));
      }
      setId(null);
      setGroups([]);
    }
    setKind(next);
    if (next === 'QUESTION') setGroups((g) => (g.length ? g : [{ name: '', options: [] }]));
    setStep(1);
  };
  const pickCover = async () => {
    setError('');
    setUpload(0);
    try {
      const [url] = await pickAndUpload((p) => setUpload(p));
      if (url) set({ cover: url });
    } catch (e) {
      setError(voteFailure(e, tr('memberVote.photoFailed')));
    } finally {
      setUpload(null);
    }
  };

  const opensAt = f.opens ? join(f.opens) : new Date();
  const closesAt = join(f.closes);
  const toManage = () => {
    if (router.canGoBack()) router.back();
    else router.replace(`/voting/mine/${id}` as never);
  };
  const save = async () => {
    if (!kind) return;
    setError('');
    if (step === 1 && !locked) {
      if (f.title.trim().length < VOTE_LIMITS.title[0]) return setError(tr('memberVote.nameShort', { count: VOTE_LIMITS.title[0] }));
      const wrong = voteDatesProblem(opensAt, closesAt);
      if (wrong) return setError(wrong);
    }
    if (step === 2) {
      const wrong = voteGroupsProblem(kind, groups);
      if (wrong) return setError(wrong.message);
    }
    setBusy(true);
    try {
      if (step === 1) {
        const body = { about: f.about, coverImage: f.cover, ...(locked ? {} : { title: f.title.trim(), opensAt: f.opens ? opensAt.toISOString() : null, closesAt: closesAt.toISOString() }) };
        if (id) await client.patch(`/voting/mine/${id}`, body);
        else setId((await client.post<MyVote>('/voting/mine', { kind, results: f.results, ...body })).id);
      } else if (step === 2) await client.put(`/voting/mine/${id}/options`, { groups });
      else if (step === 3) await client.patch(`/voting/mine/${id}`, { results: f.results });
      else if (!live) setDone(await client.post<MyVote>(`/voting/mine/${id}/publish`));
      void qc.invalidateQueries({ queryKey: ['voting'] });
      if (locked || (step === CHECK && live)) return toManage();
      if (step === CHECK) return;
      setStep(back ? CHECK : step + 1);
      setBack(false);
    } catch (e) {
      setError(voteFailure(e, tr(step === CHECK ? 'memberVote.notPublished' : 'memberVote.notSaved')));
      const to = e instanceof ApiError ? (e.details as { step?: number } | undefined)?.step : undefined;
      if (to) {
        setBack(true);
        setStep(to);
      }
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    setError('');
    if (back) {
      setBack(false);
      setStep(CHECK);
    } else if (ready && step > 0 && !done && !locked && !live) setStep(step - 1);
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  // Android's own back button does what the arrow does.
  const now = useRef(leave);
  now.current = leave;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      now.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const edit = (i: number, g: Group | null) => {
    setGroups(g ? groups.map((x, j) => (j === i ? g : x)) : groups.filter((_, j) => j !== i));
    setError('');
  };
  const move = (i: number, by: number) => {
    const next = [...groups];
    const [g] = next.splice(i, 1);
    next.splice(i + by, 0, g!);
    setGroups(next);
  };
  const remove = async (i: number, o: Option) => {
    if (o.username && !(await confirm({ title: tr('memberVote.removeName', { name: o.name }), confirmLabel: tr('memberVote.remove'), destructive: true }))) return;
    edit(i, { ...groups[i]!, options: groups[i]!.options.filter((x) => x !== o) });
  };

  if (done) {
    return (
      <>
        <Finish
          outcome="done"
          testID="vote-ready"
          title={tr('memberVote.ready')}
          body={tr(done.phase === 'UPCOMING' ? 'memberVote.readyLater' : 'memberVote.readyNow', { when: voteTime(done.phase === 'UPCOMING' ? done.opensAt : done.closesAt) })}
          primary={{ label: tr('memberVote.invitePeople'), onPress: () => setInvite(true), testID: 'vote-ready-invite' }}
          others={[{ label: tr('memberVote.seeAsMember'), onPress: () => router.replace(`/voting/${done.slug}` as never), testID: 'vote-see' }, { label: tr('memberVote.done'), onPress: () => (router.canGoBack() ? router.back() : router.replace('/')), testID: 'vote-ready-done' }]}
        />
        <InviteSheet visible={invite} onClose={() => setInvite(false)} id={done.id} slug={done.slug} title={done.title} />
      </>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="vote-maker">
      <OfflineBanner />
      <ScreenHeader variant="compact" title={tr(live ? 'memberVote.changeVote' : 'memberVote.newVote')} back={leave} />
      {!ready ? (
        error ? (
          <View style={{ padding: t.space[4], gap: t.space[3] }}><Note bad>{error}</Note><Button variant="secondary" label={tr('common.retry')} onPress={() => setTries(tries + 1)} /></View>
        ) : <Loader style={{ marginTop: t.space[8] }} color={t.colors.text} accessibilityLabel={tr('common.loading')} />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" refreshControl={pageStretch()} contentContainerStyle={{ padding: t.space[4], paddingTop: 0, paddingBottom: t.space[8], gap: t.space[4] }}>
            {locked ? null : <Steps at={step} of={5} label={tr('memberVote.step', { at: step + 1, of: 5 })} />}
            <View style={{ gap: t.space[4] }} testID={`vote-step-${step}`}>
              {step === 0 ? (
                <>
                  <Title>{tr('memberVote.whatKind')}</Title>
                  {VOTE_KINDS.map((k) => k === 'QUESTION' ? (
                    <PressableScale key={k} onPress={() => void choose(k)} accessibilityRole="button" accessibilityLabel={`${tr(`memberVote.kinds.${k}.title`)}. ${tr(`memberVote.kinds.${k}.line`)}`} testID={`vote-kind-${k}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: 18, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                      <View style={{ width: 64, height: 64, borderRadius: 13, overflow: 'hidden' }}><VoteArt kind={k} cover={null} width={64} /></View>
                      <View style={{ flex: 1 }}><Text weight="bold">{tr(`memberVote.kinds.${k}.title`)}</Text><Text variant="caption" tone="muted">{tr(`memberVote.kinds.${k}.line`)}</Text></View>
                    </PressableScale>
                  ) : (
                    <PressableScale key={k} onPress={() => void choose(k)} accessibilityRole="button" accessibilityLabel={`${tr(`memberVote.kinds.${k}.title`)}. ${tr(`memberVote.kinds.${k}.line`)}`} testID={`vote-kind-${k}`}>
                      <VotePicture kind={k} cover={null} width={width} height={236}>
                        <White variant="title">{tr(`memberVote.kinds.${k}.title`)}</White>
                        <White>{tr(`memberVote.kinds.${k}.line`)}</White>
                        <White variant="caption">{tr(`memberVote.kinds.${k}.eg`)}</White>
                      </VotePicture>
                    </PressableScale>
                  ))}
                </>
              ) : null}

              {step === 1 && kind ? (
                <>
                  <Title>{locked ? tr('memberVote.pictureAndAbout') : say('name')}</Title>
                  {locked ? <Note>{tr('memberVote.lockedNote')}</Note> : <TextField label={tr(kind === 'QUESTION' ? 'memberVote.question' : 'memberVote.name')} value={f.title} onChangeText={(title) => set({ title })} maxLength={VOTE_LIMITS.title[1]} placeholder={say('placeholder')} testID="vote-title" />}
                  <TextField label={tr('memberVote.aboutLabel')} value={f.about} onChangeText={(about) => set({ about })} maxLength={VOTE_LIMITS.about} multiline style={{ minHeight: 88, textAlignVertical: 'top' }} placeholder={tr(kind === 'LEADERSHIP' ? 'memberVote.aboutLeaders' : 'memberVote.aboutOther')} testID="vote-about" />
                  {locked ? null : (
                    <Rows>
                      <Line small={tr('voting.opensLabel')} big={f.opens ? voteTime(opensAt.toISOString()) : tr('memberVote.nowPublish')} onPress={() => setWhen('opens')} testID="vote-opens" />
                      <Line small={tr('voting.closesLabel')} big={voteTime(closesAt.toISOString())} onPress={() => setWhen('closes')} testID="vote-closes" />
                    </Rows>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                    <View style={{ width: 104, height: 78, borderRadius: 12, overflow: 'hidden' }}><VoteArt kind={kind} cover={f.cover || null} width={104} /></View>
                    <View style={{ flex: 1, gap: t.space[1] }}>
                      <Text weight="semibold">{tr('memberVote.picture')}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
                        <Button full={false} size="sm" variant="secondary" loading={upload !== null} label={tr(f.cover ? 'memberVote.change' : 'memberVote.useMine')} onPress={() => void pickCover()} testID="vote-cover" />
                        {f.cover && upload === null ? <Button full={false} size="sm" variant="dangerText" label={tr('memberVote.remove')} onPress={() => set({ cover: '' })} /> : null}
                      </View>
                    </View>
                  </View>
                </>
              ) : null}

              {step === 2 && kind ? (
                <>
                  <Title>{say('people')}</Title>
                  {groups.map((g, i) => (
                    <View key={i} testID="vote-group" style={{ paddingHorizontal: t.space[4], paddingVertical: t.space[2], borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                      {kind !== 'QUESTION' ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text variant="heading" weight="bold" accessibilityRole="header" style={{ flex: 1 }}>{g.name}</Text>
                          <IconButton icon="ellipsis" label={tr('memberVote.changeName', { name: g.name })} onPress={() => setEditing(i)} testID="vote-group-menu" />
                        </View>
                      ) : null}
                      {g.options.map((o, j) => (
                        <View key={j} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
                          {kind !== 'QUESTION' ? <Avatar name={o.name} size={40} /> : null}
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text weight="semibold">{o.name}</Text>
                            {o.username || o.about ? <Text variant="caption" tone="muted" numberOfLines={1}>{[o.username, o.about].filter(Boolean).join(', ')}</Text> : null}
                          </View>
                          <IconButton icon="x" label={tr('host.remove', { what: o.name })} onPress={() => void remove(i, o)} testID="vote-remove" />
                        </View>
                      ))}
                      {g.options.length < VOTE_LIMITS.options[1] ? <Button full={false} variant="ghost" icon="plus" label={say('add')} onPress={() => setAdding(i)} testID="vote-add" /> : null}
                    </View>
                  ))}
                  {kind !== 'QUESTION' && groups.length < VOTE_LIMITS.groups ? <Button variant="secondary" label={say('addGroup')} onPress={() => setEditing('new')} testID="vote-add-group" /> : null}
                </>
              ) : null}

              {step === 3 && kind ? (
                <>
                  <Title>{tr('memberVote.rules')}</Title>
                  <View style={{ padding: t.space[4], gap: t.space[3], borderRadius: 16, backgroundColor: t.colors.surfaceRaised }}>
                    <View><Text weight="bold">{say('rule')}</Text><Text variant="caption" tone="muted">{tr('memberVote.canChange')}</Text></View>
                    <View><Text weight="bold">{tr('memberVote.everyone')}</Text><Text variant="caption" tone="muted">{tr('memberVote.everyoneNeeds')}</Text></View>
                  </View>
                  <Text variant="heading" weight="bold" accessibilityRole="header">{tr('memberVote.whenResults')}</Text>
                  <Rows>
                    {(['HIDDEN_UNTIL_CLOSE', 'LIVE'] as const).map((v) => (
                      <Pressable key={v} onPress={() => set({ results: v })} accessibilityRole="radio" accessibilityState={{ checked: f.results === v }} testID={`vote-results-${v}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[4] }}>
                        <View style={{ flex: 1 }}><Text weight="bold">{tr(`memberVote.show.${v}`)}</Text><Text variant="caption" tone="muted">{tr(`memberVote.show.${v}_BODY`)}</Text></View>
                        <Ring on={f.results === v} />
                      </Pressable>
                    ))}
                  </Rows>
                </>
              ) : null}

              {step === CHECK && kind ? (
                <>
                  <Title>{tr(live ? 'memberVote.whatChange' : 'memberVote.checkFirst')}</Title>
                  <VotePicture kind={kind} cover={f.cover || null} width={width} height={200}><White variant="caption">{say('title')}</White><White variant="title">{f.title}</White></VotePicture>
                  <Rows>
                    <Line edit big={f.opens ? voteTime(opensAt.toISOString()) : tr(live ? 'memberVote.isOpen' : 'memberVote.opensOnPublish')} small={tr('voting.closes', { when: voteTime(closesAt.toISOString()) })} onPress={() => { setBack(true); setStep(1); }} testID="vote-edit-1" />
                    <Line edit big={(kind === 'QUESTION' ? groups.flatMap((g) => g.options.map((o) => o.name)) : groups.map((g) => g.name)).join(', ') || tr('memberVote.nobodyYet')} small={tr(kind === 'QUESTION' ? 'memberVote.answers' : kind === 'AWARD' ? 'memberVote.nominees' : 'voting.candidates', { count: groups.reduce((n, g) => n + g.options.length, 0) })} onPress={() => { setBack(true); setStep(2); }} testID="vote-edit-2" />
                    <Line edit big={say('rule')} small={tr('memberVote.resultsShown', { when: tr(`memberVote.show.${f.results}`) })} onPress={() => { setBack(true); setStep(3); }} testID="vote-edit-3" />
                  </Rows>
                  <Note>{tr('memberVote.afterFirst')}</Note>
                </>
              ) : null}

              {error ? <Note bad testID="vote-maker-error">{error}</Note> : null}
              {step > 0 ? <Button size="lg" loading={busy} disabled={upload !== null} label={tr(locked || back ? 'common.save' : step < CHECK ? 'memberVote.continue' : live ? 'memberVote.done' : 'memberVote.publish')} onPress={() => void save()} testID="vote-continue" /> : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      <WhenSheet which={when} value={when === 'opens' ? f.opens : f.closes} onPick={(v) => (when === 'opens' ? set({ opens: v }) : v && set({ closes: v }))} onClose={() => setWhen(null)} />
      {kind ? <AddSheet visible={adding !== null} title={say('add')} people={kind !== 'QUESTION'} taken={adding !== null ? (groups[adding]?.options ?? []) : []} onAdd={(o) => adding !== null && edit(adding, { ...groups[adding]!, options: [...groups[adding]!.options, o] })} onClose={() => setAdding(null)} /> : null}
      {kind ? (
        <GroupSheet
          key={String(editing)}
          visible={editing !== null}
          title={editing === 'new' ? say('addGroup') : say('changeGroup')}
          name={typeof editing === 'number' ? (groups[editing]?.name ?? '') : ''}
          onSave={(name) => { if (editing === 'new') setGroups([...groups, { name, options: [] }]); else if (editing !== null) edit(editing, { ...groups[editing]!, name }); setError(''); setEditing(null); }}
          onUp={typeof editing === 'number' && editing > 0 ? () => { move(editing, -1); setEditing(null); } : undefined}
          onDown={typeof editing === 'number' && editing < groups.length - 1 ? () => { move(editing, 1); setEditing(null); } : undefined}
          onRemove={typeof editing === 'number' ? () => { edit(editing, null); setEditing(null); } : undefined}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const Title = ({ children }: { children: string }) => <Text variant="title" accessibilityRole="header">{children}</Text>;

/** White words on a picture, in both themes. */
function White({ children, variant }: { children: string; variant?: 'title' | 'caption' }) {
  const t = useTheme();
  return <Text variant={variant} weight={variant === 'title' ? 'bold' : undefined} style={{ color: t.colors.onImage }}>{children}</Text>;
}

function Line({ big, small, edit, onPress, testID }: { big: string; small: string; edit?: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const quiet = <Text variant="caption" tone="muted">{small}</Text>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${big}, ${small}`} testID={testID} style={({ pressed }) => ({ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[2], opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1, minWidth: 0 }}>{edit ? null : quiet}<Text weight="bold" numberOfLines={2}>{big}</Text>{edit ? quiet : null}</View>
      {edit ? <Text variant="label" tone="muted" weight="semibold">{tr('memberVote.edit')}</Text> : <Icon name="chevron-right" size={18} color={t.colors.textMuted} />}
    </Pressable>
  );
}

function WhenSheet({ which, value, onPick, onClose }: { which: 'opens' | 'closes' | null; value: Moment | null; onPick: (v: Moment | null) => void; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const time = value?.t ?? '08:00';
  const day = value?.d ?? split(new Date(Date.now() + 86_400_000)).d;
  return (
    <Sheet visible={!!which} onClose={onClose} title={tr(which === 'closes' ? 'memberVote.votingCloses' : 'memberVote.votingOpens')} keyboard testID="vote-when" footer={<Button label={tr('memberVote.done')} onPress={onClose} testID="vote-when-done" />}>
      <View style={{ gap: t.space[4] }}>
        {which === 'opens' ? <View style={{ flexDirection: 'row' }}><Pill label={tr('memberVote.nowPublish')} on={!value} onPress={() => onPick(null)} testID="vote-when-now" /></View> : null}
        <View style={{ gap: t.space[2] }}><Text variant="label" weight="semibold">{tr('memberVote.day')}</Text><DayStrip value={value?.d ?? ''} onPick={(d) => onPick({ d, t: time })} testID="vote-days" /></View>
        <View style={{ gap: t.space[2] }}>
          <Text variant="label" weight="semibold">{tr('memberVote.time')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {TIMES.map((x) => <Pill key={x} label={x} on={!!value && time === x} onPress={() => onPick({ d: day, t: x })} />)}
            <TimeInput value={value ? time : ''} onChange={(x) => onPick({ d: day, t: x })} label={tr('host.when.exactTime')} />
          </View>
        </View>
      </View>
    </Sheet>
  );
}

function AddSheet({ visible, title, people, taken, onAdd, onClose }: { visible: boolean; title: string; people: boolean; taken: Option[]; onAdd: (o: Option) => void; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [username, setUsername] = useState<string | null>(null);
  const clear = () => {
    setName('');
    setAbout('');
    setUsername(null);
  };
  useEffect(() => { if (visible) clear(); }, [visible]);
  const twice = taken.some((o) => o.name.trim().toLowerCase() === name.trim().toLowerCase());
  const add = (close: boolean) => {
    onAdd({ name: name.trim(), about: about.trim(), username });
    if (close) onClose();
    else clear();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={title} keyboard testID="vote-add-sheet" footer={<View style={{ flexDirection: 'row', gap: t.space[2] }}><Button grow variant="secondary" label={tr('memberVote.addAnother')} disabled={!name.trim() || twice} onPress={() => add(false)} testID="vote-add-more" /><Button grow label={tr('memberVote.add')} disabled={!name.trim() || twice} onPress={() => add(true)} testID="vote-add-save" /></View>}>
      <View style={{ gap: t.space[4] }}>
        {people ? username ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[3], borderRadius: 14, backgroundColor: t.colors.surfaceRaised }}>
            <View style={{ flex: 1, minWidth: 0 }}><Text variant="caption" tone="muted">{tr('memberVote.member')}</Text><Text weight="bold" numberOfLines={1}>{username}</Text></View>
            <Button full={false} size="sm" variant="ghost" label={tr('memberVote.remove')} onPress={() => setUsername(null)} />
          </View>
        ) : <FindMember placeholder={tr('memberVote.findMember')} skip={taken.map((o) => o.username ?? '')} onPick={(m) => { setUsername(m.username); setName(m.firstName); }} /> : null}
        <TextField label={tr(!people ? 'memberVote.answer' : username ? 'memberVote.nameShown' : 'memberVote.orType')} error={twice ? tr('memberVote.twice') : undefined} value={name} onChangeText={setName} maxLength={VOTE_LIMITS.optionName} testID="vote-add-name" />
        <TextField label={tr('memberVote.fewWords')} value={about} onChangeText={setAbout} maxLength={VOTE_LIMITS.optionAbout} multiline style={{ minHeight: 72, textAlignVertical: 'top' }} testID="vote-add-about" />
        {people && username ? <Text variant="caption" tone="muted">{tr('memberVote.theyAreTold')}</Text> : null}
      </View>
    </Sheet>
  );
}

/** Names a role or category; an existing one can also be moved or removed (asked once more, in the same sheet). */
function GroupSheet({ visible, title, name: was, onSave, onUp, onDown, onRemove, onClose }: { visible: boolean; title: string; name: string; onSave: (name: string) => void; onUp?: () => void; onDown?: () => void; onRemove?: () => void; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [name, setName] = useState(was);
  const [sure, setSure] = useState(false);
  return (
    <Sheet visible={visible} onClose={onClose} title={title} keyboard testID="vote-group-sheet">
      {sure ? (
        <View style={{ gap: t.space[4] }}>
          <Text>{tr('memberVote.removeGroup', { name: was })}</Text>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}><Button grow variant="dangerText" label={tr('common.cancel')} onPress={() => setSure(false)} /><Button grow variant="danger" label={tr('memberVote.remove')} onPress={onRemove} testID="vote-group-remove-yes" /></View>
        </View>
      ) : (
        <View style={{ gap: t.space[4] }}>
          <TextField label={tr('memberVote.name')} value={name} onChangeText={setName} maxLength={VOTE_LIMITS.groupName} testID="vote-group-name" />
          <Button label={tr(onRemove ? 'common.save' : 'memberVote.add')} disabled={!name.trim()} onPress={() => onSave(name.trim())} testID="vote-group-save" />
          {onUp || onDown || onRemove ? (
            <View>
              {onUp ? <Action label={tr('memberVote.moveUp')} onPress={onUp} /> : null}
              {onDown ? <Action label={tr('memberVote.moveDown')} onPress={onDown} /> : null}
              {onRemove ? <Action danger label={tr('memberVote.remove')} onPress={() => setSure(true)} testID="vote-group-remove" /> : null}
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
