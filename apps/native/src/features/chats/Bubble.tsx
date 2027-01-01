import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { plainName } from '@/core/names';
import { sized } from '@/core/images';
import { Icon, Text, useTheme } from '@/ui';
import { Avatar } from './Avatar';
import { type ChatMessage, photoCaption, photoOf } from './engine';
import { bubbleTime } from './format';

const ROUND = 18;
const CORNER = 5;
/** The author's picture beside a run of messages in a group. */
const FACE = 30;
const BARS = [6, 11, 18, 13, 22, 16, 8, 19, 24, 14, 9, 21, 16, 11, 18, 7, 13, 19, 9, 6];
/** File names the website and phones give a recording: not worth showing beside the player. */
const RECORDING = /^(voice message|[^\s/]+\.(webm|m4a|mp3|ogg|oga|wav|aac|mp4))$/i;

/** What sending has come to, small, at the end of the time. */
function Sent({ read, color }: { read: boolean; color: string }) {
  const { t: tr } = useTranslation();
  return (
    <View accessible accessibilityLabel={tr(read ? 'chats.read' : 'chats.sent')} testID={read ? 'chat-read' : 'chat-sent'} style={{ flexDirection: 'row' }}>
      <Icon name="check" size={14} color={color} strokeWidth={2.2} />
      {read ? <Icon name="check" size={14} color={color} strokeWidth={2.2} style={{ marginLeft: -9 }} /> : null}
    </View>
  );
}

/** One message: mine solid on the right, theirs on a card on the left, with the time inside. */
export function Bubble({
  message: m,
  showName,
  locale,
  read = false,
  face,
  onFailed,
  onActions,
  onOpenPhoto,
  onOpenAttachment,
}: {
  message: ChatMessage;
  showName: boolean;
  locale: string;
  /** The other person has read it (private chats, when both share that). */
  read?: boolean;
  /** Group chats: whose picture stands beside the message; null keeps its place empty. */
  face?: { name: string; uri: string | null } | null;
  onFailed: () => void;
  onActions?: () => void;
  onOpenPhoto: (uri: string) => void;
  onOpenAttachment: (url: string) => void;
}) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const ink = m.mine ? t.colors.onPrimary : t.colors.text;
  const quiet = m.mine ? t.colors.onPrimary : t.colors.textMuted;
  const failed = m.state === 'failed';
  const photo = photoOf(m);
  // Video, voice notes and documents open in the in-app browser.
  const file = !photo && !m.removed ? (m.attachments[0] ?? null) : null;
  const voice = !!file && (m.kind === 'VOICE' || m.kind === 'AUDIO');
  const body = m.removed ? tr('chats.removed') : photo ? photoCaption(m.body, tr('chats.photo')) : voice ? (RECORDING.test(m.body.trim()) ? '' : m.body) : m.body || (file ? tr('chats.attachment') : '');
  const name = showName && m.authorName ? plainName(m.authorName) : null;
  const picture = Math.round(Math.min(256, width * 0.68 - (face === undefined ? 0 : FACE)));
  const bare = !!photo && !body;
  // The message menu for a screen reader, on whatever it lands on.
  const menu = onActions ? { accessibilityActions: [{ name: 'longpress' as const, label: tr('report.menu') }], onAccessibilityAction: onActions } : null;

  const time = (color: string, faint = 0.78): ReactNode => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, opacity: faint }}>
      <Text variant="caption" tabular maxFontSizeMultiplier={1.3} style={{ fontSize: 11, lineHeight: 15, color }}>
        {m.state === 'sending' ? tr('chats.sending') : bubbleTime(m.createdAt, locale)}
      </Text>
      {m.mine && m.state === 'sent' && !m.removed ? <Sent read={read} color={color} /> : null}
    </View>
  );

  const bubble = (
    <View
      style={{
        flexShrink: 1,
        backgroundColor: m.mine ? t.colors.primary : t.colors.surface,
        borderRadius: ROUND,
        borderBottomRightRadius: m.mine ? CORNER : ROUND,
        borderBottomLeftRadius: m.mine ? ROUND : CORNER,
        overflow: 'hidden',
        opacity: m.state === 'sending' ? 0.75 : 1,
      }}
    >
      {name || m.replyTo ? (
        <View style={{ paddingHorizontal: 13, paddingTop: 8, gap: 5 }}>
          {name ? <Text variant="caption" weight="bold" numberOfLines={1}>{name}</Text> : null}
          {m.replyTo ? (
            <View style={{ borderLeftWidth: 3, borderLeftColor: m.mine ? t.colors.onPrimary : t.colors.text, borderRadius: 2, paddingLeft: 8, marginBottom: 2 }}>
              {m.replyTo.author ? <Text variant="caption" weight="semibold" numberOfLines={1} style={{ color: ink }}>{plainName(m.replyTo.author)}</Text> : null}
              <Text variant="caption" numberOfLines={2} style={{ color: quiet, opacity: m.mine ? 0.8 : 1 }}>{m.replyTo.body}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {photo ? (
        <Pressable
          onPress={() => onOpenPhoto(photo)}
          onLongPress={onActions}
          delayLongPress={350}
          accessibilityRole="imagebutton"
          accessibilityLabel={body || tr('chats.photo')}
          accessibilityHint={tr('chats.viewPhoto')}
          {...menu}
          testID="chat-bubble-photo"
          style={{ margin: 4 }}
        >
          <Image testID="chat-photo-image" source={{ uri: sized(photo, picture) }} style={{ width: picture, height: picture, borderRadius: ROUND - 4, borderBottomLeftRadius: bare && m.mine ? ROUND - 4 : 6, borderBottomRightRadius: bare && !m.mine ? ROUND - 4 : 6, backgroundColor: t.colors.surfaceRaised }} contentFit="cover" transition={150} recyclingKey={photo} />
          {bare ? (
            <View pointerEvents="none" style={{ position: 'absolute', right: 7, bottom: 7, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 11, backgroundColor: t.colors.scrim }}>
              {time(t.colors.onImage, 1)}
            </View>
          ) : null}
        </Pressable>
      ) : null}
      {bare ? null : (
        <View style={{ paddingHorizontal: 13, paddingTop: photo ? 3 : name || m.replyTo ? 2 : 9, paddingBottom: 7 }}>
          {voice ? (
            <Pressable onPress={() => onOpenAttachment(file!)} onLongPress={onActions} delayLongPress={350} accessibilityRole="button" accessibilityLabel={tr('chats.voice')} accessibilityHint={tr('chats.openVoice')} {...menu} testID="chat-voice" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: m.mine ? t.colors.onPrimary : t.colors.primary }}>
                <Icon name="play" size={19} filled color={m.mine ? t.colors.primary : t.colors.onPrimary} />
              </View>
              <View aria-hidden style={{ flexDirection: 'row', alignItems: 'center', gap: 2.5 }}>
                {BARS.map((h, i) => <View key={i} style={{ width: 2.5, height: h, borderRadius: 2, backgroundColor: ink, opacity: 0.7 }} />)}
              </View>
            </Pressable>
          ) : null}
          {file && !voice ? (
            <Pressable onPress={() => onOpenAttachment(file)} onLongPress={onActions} delayLongPress={350} accessibilityRole="link" {...menu} testID="chat-file" hitSlop={6} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, opacity: pressed ? 0.7 : 1 })}>
              <Icon name={m.kind === 'VIDEO' ? 'video' : 'paperclip'} size={19} color={ink} />
              <Text weight="semibold" numberOfLines={2} style={{ color: ink, flexShrink: 1 }}>{body}</Text>
            </Pressable>
          ) : body ? (
            <Text style={{ color: m.removed ? quiet : ink, fontStyle: m.removed ? 'italic' : 'normal', maxWidth: photo ? picture - 18 : undefined }}>{body}</Text>
          ) : null}
          <View style={{ alignSelf: 'flex-end', marginTop: 1 }}>{time(quiet)}</View>
        </View>
      )}
    </View>
  );

  const placed = (
    <View style={{ maxWidth: '82%', alignSelf: m.mine ? 'flex-end' : 'flex-start', flexDirection: 'row', gap: 8 }}>
      {face === undefined ? null : <View aria-hidden style={{ width: FACE }}>{face ? <Avatar name={face.name} uri={face.uri} size={FACE} /> : null}</View>}
      {bubble}
    </View>
  );

  if (failed) {
    return (
      <Pressable onPress={onFailed} accessibilityRole="button" accessibilityLabel={`${body || tr('chats.photo')}. ${tr('chats.notSentTap')}`} style={{ gap: 3 }}>
        {placed}
        <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 4 }}>
          <Icon name="circle-alert" size={14} color={t.colors.danger} />
          <Text variant="caption" weight="semibold" tone="danger">{tr('chats.notSentTap')}</Text>
        </View>
      </Pressable>
    );
  }
  if (!onActions) return placed;
  // iPhone reads a pressable as one thing and hides what is inside it, so a message with
  // something to open is not one thing: its photo, recording or file is reached by itself.
  return (
    <Pressable accessible={!photo && !file} onLongPress={onActions} delayLongPress={350} accessibilityHint={tr('report.hint')} {...menu} testID={`chat-message-${m.id}`}>
      {placed}
    </Pressable>
  );
}
