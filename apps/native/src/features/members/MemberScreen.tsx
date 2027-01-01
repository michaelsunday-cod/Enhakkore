import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { sized } from '@/core/images';
import { useSession } from '@/core/session/SessionProvider';
import { ActionSheet, Avatar, Button, Card, HeroButton, Icon, IconButton, OfflineBanner, ReportSheet, Text, useConfirm, useTheme, StatusShade } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { CHAT_REPORT_REASONS } from '../chats/safety';
import { absolute } from '../impact/data';
import { RecapsSection } from '../recaps/RecapsSection';
import { canOpenChat, followLabelKey, friendState, loadMember } from './data';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** The height of the cover picture, when the member has one. */
const COVER = 176;

/**
 * A member's public profile (only what they show to everyone; never phone or
 * email), laid out like the apps people know: picture, username, name, a short
 * introduction and one row of buttons, then their recaps. Block and Report are in
 * the menu at the top right.
 */
export function MemberScreen({ username }: { username: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const { user } = useSession();
  const card = useQuery({
    queryKey: ['member', username],
    queryFn: () => loadMember(username, !!user),
  });
  const id = card.data?.id ?? null;
  const rel = useQuery({
    queryKey: ['member', 'rel', id],
    queryFn: () => api.members.relationship(id!),
    enabled: !!id && id !== user?.id,
  });
  const pull = usePullRefresh(async () => {
    await card.refetch();
    if (id) await rel.refetch();
  });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [menu, setMenu] = useState(false);
  const confirm = useConfirm();
  const reasons = useMemo(
    () =>
      CHAT_REPORT_REASONS.map((key) => ({
        key,
        label: tr(`report.reason.${key}`),
        sendAs: tr(`report.reason.${key}`, { lng: 'en' }),
      })),
    [tr],
  );
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';

  const c = card.data;
  if (!c) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <View style={{ padding: t.space[3] }}>
          <BackButton />
        </View>
        {card.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{errorMessage(card.error)}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void card.refetch()} testID="member-retry" />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const run = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await work();
      if (done) setNote(done);
      await qc.invalidateQueries({ queryKey: ['member', 'rel', id] });
      // A private profile opens (or closes) when the friendship changes.
      await qc.invalidateQueries({ queryKey: ['member', username] });
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const openChat = async () => {
    setBusy(true);
    try {
      const r = await api.members.message(id!);
      router.push(`/chats/direct/${r.id}`);
    } catch (error) {
      setNote(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const block = async () => {
    const yes = await confirm({ title: tr('report.blockTitle', { name: handle }), body: tr('report.blockBody'), confirmLabel: tr('report.block'), destructive: true });
    if (!yes) return;
    await run(() => api.chats.block(id!), tr('member.blocked'));
    await qc.invalidateQueries({ queryKey: ['settings', 'blocked'] });
  };

  /** Ends the friendship. The list of friends is what knows the connection to end. */
  const unfriend = async () => {
    const yes = await confirm({ title: tr('friends.removeTitle', { name: handle }), body: tr('friends.removeBody'), confirmLabel: tr('friends.remove'), destructive: true });
    if (!yes) return;
    await run(async () => {
      const friend = (await api.members.friends()).friends.find((f) => f.member.id === id);
      if (friend) await api.members.removeFriend(friend.id);
    }, tr('friends.removed'));
    await qc.invalidateQueries({ queryKey: ['social'] });
  };

  const place = [c.city, c.country].filter(Boolean).join(', ');
  const cover = absolute(c.coverImage);
  const handle = c.username ? c.username : c.name;
  const r = rel.data;
  const isMe = !!id && id === user?.id;

  const canAct = !isMe && !!r && !r.blocked;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // The bar over a cover needs its own glass; on the plain page the icons take the page's ink.
  const bar = (
    <View pointerEvents="box-none" style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: t.space[4] }}>
      {cover ? <HeroButton icon="chevron-left" label={tr('common.back')} onPress={goBack} testID="back-button" /> : <BackButton />}
      {canAct ? (
        cover ? <HeroButton icon="ellipsis" label={tr('report.menu')} onPress={() => setMenu(true)} testID="member-menu" /> : <IconButton icon="ellipsis" label={tr('report.menu')} size="lg" onPress={() => setMenu(true)} testID="member-menu" />
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="member-page">
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingBottom: t.space[8] }}>
        {cover ? (
          <View style={{ width: '100%', height: COVER, backgroundColor: t.colors.header }} testID="member-cover">
            <Image source={{ uri: sized(cover, width) }} style={{ width: '100%', height: COVER }} contentFit="cover" accessibilityIgnoresInvertColors />
            <SafeAreaView edges={['top']} pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
              {bar}
            </SafeAreaView>
          </View>
        ) : (
          <SafeAreaView edges={['top']}>{bar}</SafeAreaView>
        )}
        <View style={{ paddingHorizontal: t.space[4], gap: t.space[5] }}>
          <OfflineBanner />
          <View style={{ gap: t.space[4], marginTop: cover ? -52 : 0 }} testID="member-card">
            <View style={{ alignItems: 'center', gap: 2 }}>
              <View style={{ padding: 4, borderRadius: 52, backgroundColor: t.colors.background, marginBottom: t.space[2] }}>
                <Avatar name={c.name || handle} uri={absolute(c.avatarUrl)} size={96} />
              </View>
              <Text variant="section" weight="bold" accessibilityRole="header" numberOfLines={1} center>
                {handle}
              </Text>
              {c.username && c.name && c.name.replace(/^@/, '') !== c.username ? (
                <Text tone="muted" numberOfLines={1} center>
                  {c.name}
                </Text>
              ) : null}
              {place ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name="map-pin" size={14} color={t.colors.textMuted} />
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {place}
                  </Text>
                </View>
              ) : null}
            </View>
            {c.headline || c.bio ? (
              <View style={{ gap: t.space[1], paddingHorizontal: t.space[4] }}>
                {c.headline ? <Text weight="semibold" center>{c.headline}</Text> : null}
                {c.bio ? <Text center>{c.bio}</Text> : null}
              </View>
            ) : null}

            {isMe ? (
              <Button label={tr('member.editProfile')} variant="secondary" icon="pencil" onPress={() => router.push('/account/profile')} />
            ) : !r ? (
              rel.isError ? (
                <Card>
                  <Text>{errorMessage(rel.error)}</Text>
                  <Button label={tr('common.retry')} variant="secondary" onPress={() => void rel.refetch()} testID="member-rel-retry" />
                </Card>
              ) : rel.isPending && id ? (
                <Loader color={t.colors.primary} />
              ) : null
            ) : r.blocked ? (
              <View style={{ gap: t.space[2] }}>
                <Text tone="muted" center>{tr('member.youBlocked')}</Text>
                <Button label={tr('member.unblock')} variant="secondary" onPress={() => void run(() => api.settings.unblock(id!), tr('member.unblocked'))} loading={busy} />
              </View>
            ) : (
              <View style={{ gap: t.space[2] }}>
                {/* One row, equal widths, words on one line: Message first when it is allowed, then Follow, then the friend button. */}
                <View style={{ flexDirection: 'row', gap: t.space[2] }} testID="member-actions">
                  {canOpenChat(r) ? <Button label={tr('member.message')} icon="message-circle" grow disabled={busy} onPress={() => void openChat()} testID="member-message" /> : null}
                  <Button
                    label={tr(`member.${followLabelKey(r)}`)}
                    variant={r.following || canOpenChat(r) ? 'secondary' : 'primary'}
                    grow
                    disabled={busy}
                    onPress={() => void run(() => (r.following ? api.members.unfollow(id!) : api.members.follow(id!)))}
                    testID="member-follow"
                  />
                  {friendState(r) === 'friends' ? (
                    <IconButton icon="users" label={tr('friends.removeName', { name: handle })} variant="filled" selected disabled={busy} onPress={() => void unfriend()} testID="member-friend" />
                  ) : friendState(r) === 'accept' ? (
                    <IconButton icon="user-plus" label={tr('member.acceptFriend')} variant="success" badge={1} disabled={busy} onPress={() => void run(() => api.members.acceptFriend(r.friendRequest!.id), tr('member.nowFriends'))} testID="member-friend" />
                  ) : friendState(r) === 'sent' ? (
                    <IconButton icon="clock" label={tr('member.requestSent')} variant="filled" disabled onPress={() => undefined} testID="member-friend" />
                  ) : (
                    <IconButton icon="user-plus" label={tr('member.addFriend')} variant="filled" disabled={busy} onPress={() => void run(() => api.members.addFriend(id!), tr('member.friendRequestSent'))} testID="member-friend" />
                  )}
                </View>
                {!canOpenChat(r) && !c.private ? (
                  <Text variant="caption" tone="muted" center>
                    {tr('member.messageRule')}
                  </Text>
                ) : null}
              </View>
            )}
            {note ? (
              <Text weight="semibold" center accessibilityLiveRegion="polite">
                {note}
              </Text>
            ) : null}
            {c.interests.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: t.space[2] }} testID="member-interests">
                {c.interests.map((tag) => (
                  <View key={tag} style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                    <Text variant="caption">{tag}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {c.private && !isMe ? (
              <Card testID="member-private">
                <Text tone="muted" center>{tr('member.private')}</Text>
              </Card>
            ) : null}
            {c.memberSince ? (
              <Text variant="caption" tone="faint" center>
                {tr('member.since', { date: new Date(c.memberSince).toLocaleDateString(locale, { month: 'long', year: 'numeric' }) })}
              </Text>
            ) : null}
          </View>
          {c.username && !r?.blocked ? (
            <View style={{ paddingTop: t.space[2] }}>
              <RecapsSection filter={{ user: c.username }} title={tr('recaps.title')} />
            </View>
          ) : null}
        </View>
      </ScrollView>
      <ActionSheet
        visible={menu}
        title={handle}
        onClose={() => setMenu(false)}
        testID="member-menu-sheet"
        actions={[
          { key: 'report', label: tr('report.reportName', { name: handle }), icon: 'flag', danger: true, onPress: () => setReporting(true) },
          { key: 'block', label: tr('report.blockName', { name: handle }), icon: 'circle-x', danger: true, onPress: () => void block() },
        ]}
      />
      <ReportSheet
        visible={reporting}
        title={tr('report.reportName', { name: handle })}
        body={tr('report.body')}
        reasons={reasons}
        blockName={handle}
        onSubmit={async (reason, alsoBlock) => {
          await api.report('USER', id!, reason);
          if (alsoBlock) await api.chats.block(id!);
          await qc.invalidateQueries({ queryKey: ['member', 'rel', id] });
          setNote(tr('member.reported'));
        }}
        onClose={() => setReporting(false)}
      />
      <StatusShade />
    </View>
  );
}
