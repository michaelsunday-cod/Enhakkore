import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { plainName } from '@/core/names';
import { sized } from '@/core/images';
import { Button, Icon, QuickTiles, Sheet, Text, useTheme, type IconName } from '@/ui';
import { Avatar } from './Avatar';

export interface ChatMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** The server kept their name back. */
  anonymous?: boolean;
  /** Enhakkore itself, not a member. */
  official?: boolean;
}

export interface ChatSheetTile { key: string; icon: IconName; label: string; onPress: () => void }
export interface ChatSheetDanger { key: string; icon: IconName; label: string; onPress: () => void }

const FIRST_MEMBERS = 8;
/** Most pictures shown: three rows' worth of three, twice. */
const MOST_PHOTOS = 18;

/** Someone can be opened only when the server named them. */
export const canOpenMember = (m: ChatMember, meId: string | null) => !!m.id && !m.id.startsWith('hidden-') && !m.anonymous && !m.official && m.id !== meId;

/**
 * Who this chat is with: the person or group, what can be done, the pictures already in the chat,
 * a group's members, and at the very end what cannot be taken back.
 */
export function ChatSheet({
  visible,
  onClose,
  name,
  second,
  image,
  group,
  tiles,
  photos,
  onPhoto,
  members = [],
  meId = null,
  onMember,
  danger,
}: {
  visible: boolean;
  onClose: () => void;
  name: string;
  second?: string;
  image: string | null;
  group: boolean;
  tiles: ChatSheetTile[];
  photos: string[];
  onPhoto: (uri: string) => void;
  members?: ChatMember[];
  meId?: string | null;
  onMember?: (id: string) => void;
  danger: ChatSheetDanger[];
}) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!visible) setAll(false);
  }, [visible]);
  // The sheet closes first, then the action runs.
  const then = (run: () => void) => () => {
    onClose();
    run();
  };
  const shown = all ? members : members.slice(0, FIRST_MEMBERS);
  return (
    <Sheet visible={visible} onClose={onClose} testID="chat-sheet">
      <View style={{ gap: t.space[5] }}>
        <View style={{ alignItems: 'center', gap: t.space[2] }}>
          <Avatar name={name} uri={image} size={108} square={group} />
          <Text variant="title" center accessibilityRole="header" numberOfLines={2} style={{ marginTop: t.space[1] }}>{name}</Text>
          {second ? <Text tone="muted" center numberOfLines={2} style={{ marginTop: -t.space[1] }}>{second}</Text> : null}
        </View>
        {tiles.length ? <QuickTiles testID="chat-sheet-tiles" items={tiles.map((x) => ({ ...x, onPress: then(x.onPress), testID: `chat-sheet-${x.key}` }))} /> : null}
        {photos.length ? (
          <View style={{ gap: t.space[2] }}>
            <Text weight="semibold" accessibilityRole="header">{tr('chats.shared')}</Text>
            <View testID="chat-sheet-photos" style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -2, rowGap: 4 }}>
              {photos.slice(0, MOST_PHOTOS).map((uri, i) => (
                <Pressable key={`${uri}-${i}`} onPress={then(() => onPhoto(uri))} accessibilityRole="imagebutton" accessibilityLabel={`${tr('chats.photo')} ${i + 1}`} accessibilityHint={tr('chats.viewPhoto')} style={({ pressed }) => ({ width: '33.33%', aspectRatio: 1, paddingHorizontal: 2, opacity: pressed ? 0.7 : 1 })}>
                  <Image source={{ uri: sized(uri, 130) }} style={{ flex: 1, borderRadius: 10, backgroundColor: t.colors.surfaceRaised }} contentFit="cover" transition={150} recyclingKey={uri} accessibilityIgnoresInvertColors />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {members.length ? (
          <View testID="chat-sheet-members">
            <Text weight="semibold" accessibilityRole="header" style={{ marginBottom: t.space[1] }}>{tr('chats.membersTitle')}</Text>
            {shown.map((m) => {
              const open = onMember && canOpenMember(m, meId) ? then(() => onMember(m.id)) : undefined;
              return (
                <Pressable key={m.id} disabled={!open} onPress={open} accessibilityRole={open ? 'link' : undefined} testID={`chat-member-${m.id}`} style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: pressed ? 0.6 : 1 })}>
                  <Avatar name={plainName(m.name)} uri={m.avatarUrl} size={40} />
                  <Text weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{plainName(m.name)}</Text>
                  {m.id === meId ? <Text variant="caption" tone="muted">{tr('chats.you')}</Text> : open ? <Icon name="chevron-right" size={18} color={t.colors.textMuted} /> : null}
                </Pressable>
              );
            })}
            {shown.length < members.length ? <Button label={tr('chats.allMembers', { count: members.length })} variant="secondary" onPress={() => setAll(true)} testID="chat-members-all" /> : null}
          </View>
        ) : null}
        {danger.length ? (
          <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border, paddingTop: t.space[2] }}>
            {danger.map((x) => (
              <Pressable key={x.key} onPress={then(x.onPress)} accessibilityRole="button" accessibilityLabel={x.label} testID={`chat-menu-${x.key}`} style={({ pressed }) => ({ minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: t.space[3], opacity: pressed ? 0.6 : 1 })}>
                <Icon name={x.icon} size={22} color={t.colors.danger} />
                <Text weight="semibold" tone="danger" style={{ flex: 1 }}>{x.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}
