import { VOTE_ART, VOTE_REPORT_OTHER, VOTE_REPORT_REASONS, voteLeaders, votePercent, type VoteKind } from '@enhakkore/shared';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Share, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { client } from '@/core/api';
import { WEBSITE_URL } from '@/core/config/env';
import { Avatar, Button, Icon, ImageWithFallback, Sheet, Text, TextField, useTheme } from '@/ui';
import { GradientFill } from '@/ui/ImageScrim';
import { findUsernames } from '../host/data';
import { Chip, Input } from '../host/parts';
import { groupsOf, voteFailure, type Candidate } from './data';

/** Small parts shared by the screens of votes made by members. */

/** The vote's own picture, or the drawing for its kind. Fills its box. */
export function VoteArt({ kind, cover, width }: { kind: VoteKind | null | undefined; cover: string | null; width: number }) {
  if (cover) return <ImageWithFallback uri={cover} width={width} radius={0} fallback="gradient" style={{ width: '100%', height: '100%' }} />;
  return (
    <View aria-hidden style={{ width: '100%', height: '100%', pointerEvents: 'none' }}>
      <SvgXml xml={VOTE_ART[kind ?? 'QUESTION']} width="100%" height="100%" />
    </View>
  );
}

/** A picture with white words along its lower edge. */
export function VotePicture({ kind, cover, width, height, children }: { kind: VoteKind; cover: string | null; width: number; height: number; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ height, borderRadius: 20, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: t.colors.header }}>
      {/* The speaker is drawn low: moved up, so the words never cover the face. */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: !cover && kind === 'LEADERSHIP' ? -width * 0.23 : 0, bottom: 0 }}>
        <VoteArt kind={kind} cover={cover} width={width} />
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, top: '30%', bottom: 0, pointerEvents: 'none' }}>
        <GradientFill stops={[{ offset: 0, color: '#000000', opacity: 0 }, { offset: 0.6, color: '#000000', opacity: 0.78 }, { offset: 1, color: '#000000', opacity: 0.9 }]} />
      </View>
      <View style={{ padding: t.space[4], gap: 2 }}>{children}</View>
    </View>
  );
}

export function Steps({ at, of, label }: { at: number; of: number; label: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: of }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? t.colors.text : t.colors.border }} />)}
    </View>
  );
}

export function Ring({ on }: { on: boolean }) {
  const t = useTheme();
  return (
    <View aria-hidden style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: on ? t.colors.primary : t.colors.borderControl, backgroundColor: on ? t.colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Icon name="check" size={15} strokeWidth={3} color={t.colors.onPrimary} /> : null}
    </View>
  );
}

export function Note({ bad, children, testID }: { bad?: boolean; children: ReactNode; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ padding: t.space[3], borderRadius: 14, backgroundColor: bad ? t.colors.dangerSurface : t.colors.surfaceRaised }}>
      <Text tone={bad ? 'danger' : undefined} weight={bad ? 'semibold' : undefined} accessibilityRole={bad ? 'alert' : undefined} accessibilityLiveRegion="polite">{children}</Text>
    </View>
  );
}

/** A box with thin lines between its rows. */
export function Rows({ children }: { children: ReactNode[] }) {
  const t = useTheme();
  const rows = children.flat().filter(Boolean);
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }}>
      {rows.map((row, i) => <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: t.colors.border } : null}>{row}</View>)}
    </View>
  );
}

/** One full-width line of words that can be pressed. */
export function Action({ label, danger, disabled, onPress, testID }: { label: string; danger?: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} testID={testID} style={({ pressed }) => ({ minHeight: 56, justifyContent: 'center', opacity: pressed || disabled ? 0.55 : 1, borderBottomWidth: 1, borderBottomColor: t.colors.border })}>
      <Text weight="semibold" tone={danger ? 'danger' : undefined}>{label}</Text>
    </Pressable>
  );
}

/** The totals of a vote, a group at a time. "Elected" and "Winner" only when it is final and nobody is level. */
export function VoteResults({ kind, options, counts, final, mine }: { kind: VoteKind; options: Pick<Candidate, 'id' | 'name' | 'photo' | 'category'>[]; counts: Record<string, number>; final: boolean; mine?: string[] }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <View style={{ gap: t.space[6] }} testID="vote-results">
      {groupsOf(options).map((g) => {
        const total = g.options.reduce((n, o) => n + (counts[o.id] ?? 0), 0);
        const first = voteLeaders(g.options.map((o) => o.id), counts);
        const rows = g.options.map((o, at) => ({ o, at, n: counts[o.id] ?? 0 })).sort((a, b) => b.n - a.n || a.at - b.at);
        return (
          <View key={g.name} style={{ gap: t.space[3] }}>
            <View>
              {g.name ? <Text variant="heading" weight="bold" accessibilityRole="header">{g.name}</Text> : null}
              <Text variant="caption" tone="muted">{[total ? tr('voting.votes', { count: total }) : tr('memberVote.nobodyVoted'), final && first.length > 1 ? tr('memberVote.tie') : null].filter(Boolean).join('. ')}</Text>
            </View>
            {rows.map(({ o, n }) => {
              const won = final && first.length === 1 && first[0] === o.id;
              const pct = votePercent(n, total);
              const title = won ? tr(`memberVote.won.${kind}`) : null;
              const own = mine?.includes(o.id) ? tr('voting.yourVote') : null;
              return (
                <View key={o.id} accessible accessibilityLabel={[o.name, title, own, `${pct}%`, tr('voting.votes', { count: n })].filter(Boolean).join(', ')} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                  {kind !== 'QUESTION' ? <Avatar uri={o.photo} name={o.name} size={won ? 48 : 40} /> : null}
                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 }}>
                      <Text weight={won ? 'bold' : 'semibold'}>{o.name}</Text>
                      {title ? <Text variant="caption" weight="bold" tone="success">{title}</Text> : null}
                      {own ? <Text variant="caption" tone="muted">{own}</Text> : null}
                    </View>
                    <View style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised }}>
                      <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: won ? t.colors.success : t.colors.text }} />
                    </View>
                  </View>
                  <View style={{ minWidth: 48, alignItems: 'flex-end' }}>
                    <Text weight="bold" tabular>{`${pct}%`}</Text>
                    <Text variant="caption" tone="muted" tabular>{String(n)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

export type Member = { username: string; firstName: string; avatarUrl: string | null };

/** Finds members by username, with the server's own rules about who can be found. */
export function FindMember({ onPick, skip = [], placeholder }: { onPick: (m: Member) => void; skip?: string[]; placeholder: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const needle = q.trim().replace(/^@/, '').toLowerCase();
    setError('');
    if (needle.length < 2) return setFound(null);
    let current = true;
    const timer = setTimeout(() => {
      findUsernames(needle).then((r) => { if (current) setFound(r); }).catch((e) => { if (current) { setFound(null); setError(voteFailure(e, tr('memberVote.searchFailed'))); } });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [q, tr]);
  const rows = found?.filter((f) => !skip.includes(f.username));
  return (
    <View>
      <Input value={q} onChangeText={setQ} placeholder={placeholder} accessibilityLabel={placeholder} autoCapitalize="none" autoCorrect={false} testID="vote-find" />
      {error ? <Text variant="caption" tone="danger" weight="semibold" style={{ marginTop: 8 }}>{error}</Text> : null}
      {rows && !rows.length ? <Text variant="caption" tone="muted" style={{ marginTop: 8 }}>{tr('memberVote.nobodyFound')}</Text> : null}
      {rows?.map((f) => (
        <Pressable key={f.username} onPress={() => { onPick(f); setQ(''); setFound(null); }} accessibilityRole="button" accessibilityLabel={`${f.firstName}, ${f.username}`} testID={`vote-found-${f.username}`} style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
          <Avatar uri={f.avatarUrl} name={f.firstName} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text weight="semibold" numberOfLines={1}>{f.firstName}</Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>{f.username}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Invites members by username, or shares the plain link. The link holds no code and gives no special access. */
export function InviteBody({ id, slug, title, member, onSignIn }: { id: string; slug: string; title: string; member: boolean; onSignIn?: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const url = `${WEBSITE_URL}/voting/${slug}`;
  const copy = async () => {
    await Clipboard.setStringAsync(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const send = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const r = await client.post<{ sent: number; notFound: string[] }>('/community/invites', { subjectType: 'VOTE', subjectId: id, usernames: chosen });
      setSaid({ bad: !r.sent, text: [r.sent ? tr('memberVote.invited', { count: r.sent }) : tr('memberVote.notInvited'), r.notFound.length ? tr('memberVote.notFound', { names: r.notFound.join(', ') }) : null].filter(Boolean).join(' ') });
      setChosen([]);
    } catch (e) {
      setSaid({ bad: true, text: voteFailure(e, tr('memberVote.inviteFailed')) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: t.space[4] }}>
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Button grow variant="secondary" icon="copy" label={tr(copied ? 'memberVote.copied' : 'memberVote.copyLink')} onPress={() => void copy()} testID="vote-copy" />
        <Button grow variant="secondary" icon="share-2" label={tr('common.share')} onPress={() => void Share.share({ message: `${tr('voting.shareText', { title })}\n${url}`, url, title })} testID="vote-share" />
      </View>
      {member ? (
        <>
          {chosen.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{chosen.map((u) => <Chip key={u} label={u} onRemove={() => setChosen(chosen.filter((x) => x !== u))} />)}</View> : null}
          {chosen.length < 20 ? <FindMember placeholder={tr('memberVote.search')} skip={chosen} onPick={(m) => setChosen([...chosen, m.username])} /> : null}
          {chosen.length ? <Button label={tr('memberVote.sendTo', { count: chosen.length })} loading={busy} onPress={() => void send()} testID="vote-invite-send" /> : null}
        </>
      ) : <Button variant="secondary" label={tr('memberVote.signInToInvite')} onPress={onSignIn} />}
      {said ? <Note bad={said.bad}>{said.text}</Note> : null}
    </View>
  );
}

export function InviteSheet({ visible, onClose, ...vote }: { visible: boolean; onClose: () => void; id: string; slug: string; title: string }) {
  const { t: tr } = useTranslation();
  return <Sheet visible={visible} onClose={onClose} title={tr('memberVote.invitePeople')} keyboard testID="vote-invite-sheet"><InviteBody {...vote} member /></Sheet>;
}

/** Reports a vote, or one name in it. Nothing changes on the page: our team decides. */
export function ReportBody({ target, onClose }: { target: { type: 'VOTE' | 'VOTE_CANDIDATE'; id: string }; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<'new' | 'again' | null>(null);
  const other = reason === VOTE_REPORT_OTHER;
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await client.post<{ alreadyReported?: boolean }>('/community/reports', { targetType: target.type, targetId: target.id, reason, details: details.trim() });
      setSent(r.alreadyReported ? 'again' : 'new');
    } catch (e) {
      setError(voteFailure(e, tr('memberVote.reportFailed')));
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <View style={{ gap: t.space[4] }} testID="vote-report-sent">
        <Text accessibilityLiveRegion="polite">{tr(sent === 'again' ? 'memberVote.reportedAlready' : 'memberVote.reported')}</Text>
        <Button label={tr('memberVote.done')} onPress={onClose} />
      </View>
    );
  }
  return (
    <View style={{ gap: t.space[4] }}>
      <View accessibilityRole="radiogroup">
        {VOTE_REPORT_REASONS.map((r, i) => (
          // What the team reads is always English, like every other report.
          <Pressable key={r} onPress={() => setReason(r)} accessibilityRole="radio" accessibilityState={{ checked: reason === r }} testID={`vote-reason-${i}`} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
            <Text style={{ flex: 1 }}>{tr(`memberVote.reasons.r${i}`)}</Text>
            <Ring on={reason === r} />
          </Pressable>
        ))}
      </View>
      <TextField label={tr(other ? 'memberVote.whatIsWrong' : 'memberVote.anythingElse')} value={details} onChangeText={setDetails} maxLength={1000} multiline style={{ minHeight: 88, textAlignVertical: 'top' }} testID="vote-report-details" />
      {error ? <Note bad>{error}</Note> : null}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Button grow variant="dangerText" label={tr('common.cancel')} onPress={onClose} />
        <Button grow variant="danger" label={tr('memberVote.sendReport')} loading={busy} disabled={!reason || (other && !details.trim())} onPress={() => void send()} testID="vote-report-send" />
      </View>
    </View>
  );
}
