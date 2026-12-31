import type { DirectSummary, DirectThread, GroupDetails, GroupSummary, TripGroupSummary } from '@enhakkore/api-client';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { Alert, FlatList, Modal, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { sized } from '@/core/images';
import { openLink } from '@/core/links';
import { plainName } from '@/core/names';
import { useSession } from '@/core/session/SessionProvider';
import { uploadFile } from '@/core/upload';
import { Button, Icon, IconButton, OfflineBanner, PressableScale, ReportSheet, Text, useConfirm, useReducedMotion, useTheme, useToast } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { appPathFor } from '../explore/appPath';
import { Avatar } from './Avatar';
import { Bubble } from './Bubble';
import { ChatSheet, type ChatMember } from './ChatSheet';
import { type ChatMessage, photoCaption, photoOf } from './engine';
import { dayLabel, placeOf, startLabel } from './format';
import { isCommunityChat, previewKindOf } from './inbox';
import { MessageMenu, type MessageAction } from './MessageMenu';
import { CHAT_REPORT_REASONS, canBlockAuthor, canReply, canReport } from './safety';
import { WeavePattern } from './WeavePattern';
import { pickPhoto, preparePhoto } from './pickPhoto';
import { PhotoSheet, type PickedPhoto } from './PhotoSheet';
import { type ThreadKind, infoKey, useThread } from './useThread';
import { memberPath } from '../members/data';
import { Loader } from '@/ui/Loader';
import { askFirst } from '@/ui/useConfirm';

export { Bubble };

/** What the server sends about a group beyond the shared type: who is in it (already filtered for this viewer) and when it starts. */
type GroupInfo = GroupDetails & { members?: ChatMember[]; startsAt?: string | null; lifecycle?: string | null };

/**
 * One conversation: a private chat or a group/community/activity chat. Opens
 * from what is on the phone, catches up with what it missed, shows new
 * messages live and keeps unsent ones until they go through.
 */
export function ThreadScreen({ kind, id }: { kind: ThreadKind; id: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const chat = useThread(kind, id);
  const [draft, setDraft] = useState('');
  const reduce = useReducedMotion();
  const toast = useToast();
  const { user } = useSession();
  const meId = user?.id ?? null;
  /** The message held down, with what can be done to it. */
  const [held, setHeld] = useState<ChatMessage | null>(null);
  /** The sheet about the person or group. */
  const [about, setAbout] = useState(false);
  /** The message being answered. */
  const [replying, setReplying] = useState<ChatMessage | null>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const focusSoon = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(focusSoon.current), []);
  const confirm = useConfirm();
  const [answering, setAnswering] = useState(false);
  /** What is being reported: one message, or (private chats) the whole conversation. */
  const [reporting, setReporting] = useState<{ message: ChatMessage | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [picked, setPicked] = useState<PickedPhoto | null>(null);
  const [photoProblem, setPhotoProblem] = useState<string | null>(null);
  /** The photo open full screen. */
  const [viewing, setViewing] = useState<string | null>(null);

  const direct = kind === 'direct' ? (chat.info as DirectThread | null) : null;
  /** Several people write here: names, faces, and blocking the author of a message. */
  const many = kind !== 'direct';
  const group = many ? (chat.info as GroupInfo | null) : null;
  // Until the chat's details arrive, the header shows what the inbox already knows.
  const known = useMemo(() => inboxKnows(qc, kind, id), [qc, kind, id]);
  const title = direct ? plainName(direct.member.name) : (group?.title ?? known?.title ?? '');
  const image = direct?.member.avatarUrl ?? group?.image ?? known?.image ?? null;
  const profilePath = memberPath(direct?.member.username);
  const subtitle = direct ? (direct.member.username && direct.member.username !== title ? direct.member.username : '') : group ? tr('chats.members', { count: group.memberCount }) : '';
  const pendingRequest = !!direct && direct.requestStatus === 'PENDING' && direct.incomingRequest;
  const canSend = direct ? direct.canSend : group ? group.canPost : true;

  // Read on the server once the newest messages are on screen; the inbox count then drops on every device.
  const newestId = chat.messages.length ? chat.messages[chat.messages.length - 1]!.id : null;
  useEffect(() => {
    if (kind !== 'direct' || !newestId || pendingRequest) return;
    void api.chats.markRead(id).then(() => qc.invalidateQueries({ queryKey: ['chats', 'direct'] })).catch(() => undefined);
  }, [kind, id, newestId, pendingRequest, qc]);

  const answer = async (accept: boolean) => {
    setAnswering(true);
    try {
      await api.chats.respond(id, accept);
      await qc.invalidateQueries({ queryKey: ['chats'] });
      await qc.invalidateQueries({ queryKey: infoKey(kind, id) });
    } catch (error) {
      Alert.alert(tr('chats.requests'), errorMessage(error));
    } finally {
      setAnswering(false);
    }
  };

  const onFailed = (m: ChatMessage) =>
    askFirst(tr('chats.notSent'), chat.error ? errorMessage(chat.error) : tr('chats.notSentBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('chats.delete'), style: 'destructive', onPress: () => chat.discard(m.clientId!) },
      { text: tr('chats.retry'), onPress: () => chat.retry(m.clientId!) },
    ]);

  const reasons = useMemo(() => CHAT_REPORT_REASONS.map((key) => ({ key, label: tr(`report.reason.${key}`), sendAs: tr(`report.reason.${key}`, { lng: 'en' }) })), [tr]);

  const blockMember = async (userId: string, name: string) => {
    const yes = await confirm({ title: tr('report.blockTitle', { name }), body: tr('report.blockBody'), confirmLabel: tr('report.block'), destructive: true });
    if (!yes) return;
    try {
      await api.chats.block(userId);
      await qc.invalidateQueries({ queryKey: infoKey(kind, id) });
      await qc.invalidateQueries({ queryKey: ['settings', 'blocked'] });
      Alert.alert(tr('report.blockedTitle', { name }), tr('report.blockedBody'));
    } catch (error) {
      Alert.alert(tr('report.block'), errorMessage(error));
    }
  };

  /** Opens the type field once the menu or sheet over it has gone. */
  const typeSoon = () => {
    clearTimeout(focusSoon.current);
    focusSoon.current = setTimeout(() => field.current?.focus(), 260);
  };

  /** What a quoted message says in a line: its words, or what kind of file it is. */
  const gist = (m: ChatMessage): string => {
    if (photoOf(m)) return photoCaption(m.body, tr('chats.photo')) || tr('chats.photo');
    const kindOf = previewKindOf(null, m.kind);
    if (kindOf === 'video' || kindOf === 'voice' || kindOf === 'file') return kindOf === 'file' && m.body ? m.body : tr(`chats.${kindOf}`);
    return m.body;
  };
  const authorOf = (m: ChatMessage) => (m.mine ? tr('chats.you') : plainName(m.authorName ?? title));
  const quoted = () => (replying ? { id: replying.id, body: gist(replying).slice(0, 140), author: many && !replying.mine ? replying.authorName : null } : null);

  /**
   * Holding a message down: answer it and copy its words; someone else's can also be reported or,
   * in group chats, its author blocked.
   */
  const actionsFor = (m: ChatMessage): MessageAction[] => {
    const name = m.authorName ? plainName(m.authorName) : (direct ? title : '');
    const words = m.removed ? '' : photoOf(m) ? photoCaption(m.body, tr('chats.photo')) : m.attachments.length ? '' : m.body.trim();
    return [
      ...(kind !== 'trip' && canReply(m) && canSend && !pendingRequest ? [{ key: 'reply', label: tr('chats.reply'), icon: 'reply' as const, onPress: () => { setReplying(m); typeSoon(); } }] : []),
      ...(words ? [{ key: 'copy', label: tr('chats.copy'), icon: 'copy' as const, onPress: () => void Clipboard.setStringAsync(words).then(() => toast.show({ message: tr('chats.copied') })).catch(() => undefined) }] : []),
      ...(canReport(m) ? [{ key: 'report', label: tr('report.reportMessage'), icon: 'flag' as const, danger: true, onPress: () => setReporting({ message: m }) }] : []),
      ...(canReport(m) && many && name && canBlockAuthor(m) ? [{ key: 'block', label: tr('report.blockName', { name }), icon: 'circle-x' as const, danger: true, onPress: () => void blockMember(m.authorId, name) }] : []),
    ];
  };

  const sendReport = async (reason: string, alsoBlock: boolean) => {
    const message = reporting?.message ?? null;
    if (kind === 'direct') {
      await api.chats.reportDirect(id, { ...(message ? { messageId: message.id } : {}), reason, block: alsoBlock });
      if (alsoBlock) {
        await qc.invalidateQueries({ queryKey: infoKey(kind, id) });
        await qc.invalidateQueries({ queryKey: ['settings', 'blocked'] });
      }
    } else if (message) {
      await (kind === 'trip' ? api.chats.reportTrip(id, message.id, reason) : api.chats.reportGroup(id, message.id, reason));
    }
    Alert.alert(tr('report.thanksTitle'), tr('report.thanksBody'));
  };

  const submit = () => {
    if (!draft.trim()) return;
    chat.send(draft, quoted());
    setDraft('');
    setReplying(null);
  };

  /** The photo made smaller on the phone while its owner looks at it, so Send only has to upload. */
  const readied = useRef<{ photo: PickedPhoto; file: Promise<string> } | null>(null);
  const makeReady = (photo: PickedPhoto) => {
    const file = preparePhoto(photo);
    // A problem is told when Send is tapped, not before.
    file.catch(() => undefined);
    readied.current = { photo, file };
    return file;
  };

  // A photo from the gallery is looked at first, with room for a message; only Send uploads it.
  const choosePhoto = async () => {
    if (uploading) return;
    let asset: PickedPhoto | null;
    try {
      asset = await pickPhoto();
    } catch (error) {
      // The gallery did not open or its answer could not be read: say so, and offer it again.
      askFirst(tr('chats.photoFailed'), errorMessage(error), [
        { text: tr('common.cancel'), style: 'cancel' },
        { text: tr('common.retry'), onPress: () => void choosePhoto() },
      ]);
      return;
    }
    if (!asset) return;
    setPhotoProblem(null);
    makeReady(asset);
    setPicked(asset);
  };
  /** Which try is running: closing the sheet moves it on, so a photo taken back is never sent. */
  const photoTry = useRef(0);
  const closePhoto = () => {
    photoTry.current += 1;
    setUploading(false);
    setPicked(null);
  };
  const sendPhoto = async (caption: string) => {
    if (!picked || uploading) return;
    const run = ++photoTry.current;
    setUploading(true);
    setPhotoProblem(null);
    try {
      const uri = await (readied.current?.photo === picked ? readied.current.file : makeReady(picked));
      if (run !== photoTry.current) return;
      const stored = await uploadFile('CHAT_MEDIA', { uri, type: 'image/jpeg', name: 'photo.jpg', size: 0 });
      if (run !== photoTry.current) return;
      chat.sendPhoto(stored.url, caption.trim() || tr('chats.photo'), quoted());
      setDraft('');
      setReplying(null);
      closePhoto();
    } catch (error) {
      if (run !== photoTry.current) return;
      // The next try starts from the photo itself.
      readied.current = null;
      setPhotoProblem(errorMessage(error));
      setUploading(false);
    }
  };

  const openAttachment = (url: string) => void openLink(url, router);

  // Newest at the bottom: an inverted list holds the newest first.
  const data = useMemo(() => [...chat.messages].reverse(), [chat.messages]);

  /** The pictures already in this chat, newest first. */
  const photos = useMemo(() => [...new Set(data.map(photoOf).filter((x): x is string => !!x))], [data]);
  const faces = useMemo(() => new Map((group?.members ?? []).map((m) => [m.id, m.avatarUrl])), [group?.members]);

  // The activity, event or community this chat belongs to.
  const page = group ? appPathFor(group.href) : null;
  const kindName = group ? tr(`chats.badge.${group.subjectType}`, { defaultValue: group.kindLabel }) : '';
  const when = group ? [startLabel(group.startsAt, i18n.language), group.lifecycle ? tr(`chats.lifecycle.${group.lifecycle}`, { defaultValue: '' }) : ''].filter(Boolean).join(' · ') : '';
  const community = !!group && isCommunityChat(group);
  const ready = !!direct || !!group;
  const words = { today: tr('clubs.today'), yesterday: tr('clubs.yesterday') };
  const readUpTo = direct?.otherReadAt ? Date.parse(direct.otherReadAt) : 0;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <OfflineBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[1], paddingLeft: t.space[3], paddingRight: t.space[2], paddingVertical: t.space[1], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border }}>
        <BackButton />
        <Pressable
          disabled={!ready}
          onPress={() => setAbout(true)}
          accessibilityRole="button"
          accessibilityLabel={[title || tr('chats.title'), subtitle].filter(Boolean).join(', ')}
          accessibilityHint={tr('chats.details')}
          testID="chat-header"
          style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.6 : 1 })}
        >
          {title ? <Avatar name={title} uri={image} size={38} square={many} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text weight="bold" numberOfLines={1} style={{ lineHeight: 20 }}>
              {title || tr('chats.title')}
            </Text>
            {subtitle ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {chat.refreshing && chat.messages.length ? <Loader size="small" color={t.colors.primary} accessibilityLabel={tr('chats.updating')} /> : null}
        {ready ? <IconButton icon="ellipsis" size="lg" label={tr('report.menu')} onPress={() => setAbout(true)} testID="chat-menu" /> : null}
      </View>
      {page || when ? (
        <Pressable
          disabled={!page}
          onPress={() => page && router.push(page as never)}
          accessibilityRole={page ? 'link' : undefined}
          testID="chat-linked"
          style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border, opacity: pressed ? 0.6 : 1 })}
        >
          <View aria-hidden style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceRaised }}>
            <Icon name={community ? 'users' : 'calendar-days'} size={20} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text weight="semibold" numberOfLines={1} style={{ lineHeight: 20 }}>{kindName}</Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>{when || tr('chats.seePage')}</Text>
          </View>
          {page ? <Icon name="chevron-right" size={18} color={t.colors.textMuted} /> : null}
        </Pressable>
      ) : null}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={{ flex: 1, backgroundColor: t.colors.background }}>
        <WeavePattern />
        {chat.loading ? (
          // Fills the space so the type bar stays at the bottom while the chat loads.
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Loader color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
          </View>
        ) : data.length === 0 ? (
          // Outside the list: an inverted list flips (and on Android mirrors) what it shows when empty.
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.space[6], gap: t.space[3] }}>
            <View style={{ paddingHorizontal: t.space[4], paddingVertical: t.space[2], borderRadius: t.radius.card, backgroundColor: t.colors.surface }}>
              <Text tone="muted" center>
                {chat.error ? errorMessage(chat.error) : tr('chats.noMessagesYet')}
              </Text>
            </View>
            {chat.error ? <Button label={tr('common.retry')} variant="secondary" full={false} onPress={() => void chat.refresh()} /> : null}
          </View>
        ) : (
          <FlatList
            inverted
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            data={data}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: t.space[3], flexGrow: 1 }}
            onEndReached={() => void chat.loadOlder()}
            onEndReachedThreshold={0.3}
            ListFooterComponent={chat.loadingOlder ? <Loader color={t.colors.primary} /> : undefined}
            renderItem={({ item, index }) => {
              const { day, first } = placeOf(item, data[index + 1]);
              const inGroup = many && !item.mine;
              return (
                <View style={{ marginTop: day ? 0 : first ? 10 : 3 }}>
                  {day ? (
                    <View style={{ alignSelf: 'center', marginTop: t.space[3], marginBottom: t.space[2], paddingHorizontal: 12, paddingVertical: 4, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceRaised }}>
                      <Text variant="caption" weight="semibold" tone="muted">{dayLabel(item.createdAt, i18n.language, words)}</Text>
                    </View>
                  ) : null}
                  <Bubble
                    message={item}
                    showName={inGroup && first}
                    face={inGroup ? (first ? { name: plainName(item.authorName ?? ''), uri: item.authorAvatar ?? (item.authorId ? faces.get(item.authorId) ?? null : null) } : null) : undefined}
                    read={kind === 'direct' && Date.parse(item.createdAt) <= readUpTo}
                    locale={i18n.language}
                    onFailed={() => onFailed(item)}
                    onActions={actionsFor(item).length ? () => setHeld(item) : undefined}
                    onOpenPhoto={setViewing}
                    onOpenAttachment={openAttachment}
                  />
                </View>
              );
            }}
          />
        )}
        </View>

        {pendingRequest ? (
          <View style={{ padding: t.space[3], gap: t.space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
            <Text center>{tr('chats.requestBanner', { name: title })}</Text>
            <View style={{ flexDirection: 'row', gap: t.space[2] }}>
              <View style={{ flex: 1 }}>
                <Button label={tr('chats.accept')} variant="success" onPress={() => void answer(true)} loading={answering} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={tr('chats.decline')} variant="dangerOutline" onPress={() => void answer(false)} disabled={answering} />
              </View>
            </View>
          </View>
        ) : !canSend ? (
          <View style={{ padding: t.space[4], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
            <Text tone="muted" center>
              {direct?.blocked ? tr('chats.blocked') : direct?.ageRestricted ? tr('chats.ageRestricted') : direct?.requestStatus === 'PENDING' ? tr('chats.waiting') : tr('chats.readOnly')}
            </Text>
          </View>
        ) : (
          <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
            {replying ? (
              <View testID="chat-replying" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingLeft: t.space[4], paddingRight: t.space[2], paddingTop: t.space[2] }}>
                <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 3, borderLeftColor: t.colors.text, paddingLeft: t.space[3] }}>
                  <Text variant="caption" weight="semibold" numberOfLines={1}>{tr('chats.replyingTo', { name: authorOf(replying) })}</Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>{gist(replying)}</Text>
                </View>
                <IconButton icon="x" label={tr('chats.stopReply')} onPress={() => setReplying(null)} testID="chat-reply-cancel" />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[1], paddingHorizontal: t.space[2], paddingVertical: t.space[2] }}>
              <Pressable
                onPress={() => void choosePhoto()}
                disabled={uploading}
                accessibilityRole="button"
                accessibilityLabel={tr('chats.addPhoto')}
                testID="chat-photo"
                style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
              >
                <Icon name="plus" size={26} />
              </Pressable>
              <TextInput
                ref={field}
                value={draft}
                onChangeText={setDraft}
                placeholder={tr('chats.placeholder')}
                placeholderTextColor={t.colors.textMuted}
                accessibilityLabel={tr('chats.placeholder')}
                multiline
                maxLength={2000}
                testID="chat-input"
                style={{ flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, backgroundColor: t.colors.surfaceRaised, paddingHorizontal: t.space[4], paddingTop: 11, paddingBottom: 11, marginRight: draft.trim() ? t.space[1] : t.space[2], color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 }}
              />
              {draft.trim() ? (
                <Animated.View entering={reduce ? undefined : FadeIn.duration(140)}>
                  <PressableScale onPress={submit} accessibilityLabel={tr('chats.send')} testID="chat-send" scaleTo={t.motion.scale.tab} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary }}>
                    <Icon name="send" size={20} color={t.colors.onPrimary} />
                  </PressableScale>
                </Animated.View>
              ) : null}
            </View>
          </View>
        )}
      </KeyboardAvoidingView>

      <PhotoViewer uri={viewing} onClose={() => setViewing(null)} />
      <PhotoSheet photo={picked} words={draft} sending={uploading} problem={photoProblem} onSend={(caption) => void sendPhoto(caption)} onClose={closePhoto} />

      <MessageMenu
        visible={!!held}
        mine={!!held?.mine}
        actions={held ? actionsFor(held) : []}
        onClose={() => setHeld(null)}
        preview={held ? <Bubble message={held} showName={many && !held.mine} read={kind === 'direct' && Date.parse(held.createdAt) <= readUpTo} locale={i18n.language} onFailed={() => undefined} onOpenPhoto={() => undefined} onOpenAttachment={() => undefined} /> : null}
      />
      <ChatSheet
        visible={about}
        onClose={() => setAbout(false)}
        group={many}
        // A person: their username first and their name under it; a group: its name, and what it is.
        name={direct?.member.username || title}
        second={direct ? (subtitle ? title : undefined) : [kindName, subtitle].filter(Boolean).join(' · ')}
        image={image}
        tiles={[
          ...(canSend && !pendingRequest ? [{ key: 'message', icon: 'message-circle' as const, label: tr('chats.placeholder'), onPress: typeSoon }] : []),
          ...(profilePath ? [{ key: 'profile', icon: 'user' as const, label: tr('chats.profile'), onPress: () => router.push(profilePath as never) }] : []),
          ...(page ? [{ key: 'page', icon: community ? ('users' as const) : ('calendar-days' as const), label: kindName, onPress: () => router.push(page as never) }] : []),
        ]}
        photos={photos}
        onPhoto={setViewing}
        members={group?.members}
        meId={meId}
        onMember={(memberId) => router.push(memberPath(memberId) as never)}
        danger={direct ? [
          ...(direct.blocked ? [] : [{ key: 'block', label: tr('report.blockName', { name: title }), icon: 'circle-x' as const, onPress: () => void blockMember(direct.member.id, title) }]),
          { key: 'report', label: tr('report.reportName', { name: title }), icon: 'flag' as const, onPress: () => setReporting({ message: null }) },
        ] : []}
      />
      <ReportSheet
        visible={!!reporting}
        title={reporting?.message ? tr('report.reportMessage') : tr('report.reportName', { name: title })}
        body={tr('report.body')}
        reasons={reasons}
        blockName={kind === 'direct' && !direct?.blocked ? title : null}
        onSubmit={sendReport}
        onClose={() => setReporting(null)}
      />
    </SafeAreaView>
  );
}

/** A chat photo full screen, on black; tap anywhere or the close button to go back. */
export function PhotoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width, height } = useWindowDimensions();
  return (
    <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('chats.closePhoto')} style={{ flex: 1, backgroundColor: t.colors.scrim, alignItems: 'center', justifyContent: 'center' }}>
        {uri ? <Image testID="chat-photo-full" source={{ uri: sized(uri, Math.max(width, height)) }} style={{ width, height: height * 0.86 }} contentFit="contain" transition={150} accessibilityIgnoresInvertColors /> : null}
        <View pointerEvents="none" style={{ position: 'absolute', top: 48, right: 16, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.scrimSoft }}>
          <Icon name="x" size={24} color={t.colors.onImage} />
        </View>
      </Pressable>
    </Modal>
  );
}

/** Name and picture of a chat from the inbox lists already on the phone. */
function inboxKnows(qc: QueryClient, kind: ThreadKind, id: string): { title: string; image: string | null } | null {
  if (kind === 'direct') {
    const d = qc.getQueryData<{ items: DirectSummary[] }>(['chats', 'direct'])?.items.find((x) => x.id === id);
    return d ? { title: d.member.name, image: d.member.avatarUrl } : null;
  }
  if (kind === 'trip') {
    const trip = qc.getQueryData<{ items: TripGroupSummary[] }>(['chats', 'trips'])?.items.find((x) => x.id === id);
    return trip ? { title: trip.title, image: trip.heroImage } : null;
  }
  const g = qc.getQueryData<{ items: GroupSummary[] }>(['chats', 'groups'])?.items.find((x) => x.id === id);
  return g ? { title: g.title, image: g.image } : null;
}
