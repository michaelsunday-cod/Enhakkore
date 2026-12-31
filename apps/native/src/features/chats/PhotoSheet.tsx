import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput, View, useWindowDimensions } from 'react-native';
import { Icon, PressableScale, Sheet, Text, useTheme } from '@/ui';
import { Loader } from '@/ui/Loader';

export interface PickedPhoto {
  uri: string;
  width: number;
  height: number;
}

/**
 * The chosen photo before it is sent, with room for a message. Nothing leaves the phone until
 * Send; if sending fails the photo and the words stay, and closing the sheet takes it back.
 */
export function PhotoSheet({ photo, words, sending, problem, onSend, onClose }: { photo: PickedPhoto | null; /** What was already typed in the chat. */ words: string; sending: boolean; problem: string | null; onSend: (caption: string) => void; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width, height } = useWindowDimensions();
  const [caption, setCaption] = useState('');
  const [typing, setTyping] = useState(false);
  // The last photo stays while the sheet slides away.
  const [shown, setShown] = useState<PickedPhoto | null>(null);
  if (photo && photo !== shown) setShown(photo);
  useEffect(() => {
    if (photo) setCaption(words);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);
  const wide = Math.min(width, t.layout.maxContent) - 2 * t.layout.gutter;
  const shape = shown && shown.width > 0 && shown.height > 0 ? shown.height / shown.width : 1;
  return (
    <Sheet
      visible={!!photo}
      onClose={onClose}
      title={tr('chats.sendPhoto')}
      keyboard
      testID="chat-photo-sheet"
      footer={
        <View style={{ gap: t.space[2] }}>
          {problem ? <Text variant="label" tone="danger" accessibilityLiveRegion="polite" testID="chat-photo-problem">{`${tr('chats.photoFailed')}. ${problem}`}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              editable={!sending}
              placeholder={tr('chats.photoMessage')}
              placeholderTextColor={t.colors.textMuted}
              accessibilityLabel={tr('chats.photoMessage')}
              multiline
              maxLength={2000}
              testID="chat-photo-caption"
              style={{ flex: 1, minWidth: 0, minHeight: 48, maxHeight: 120, borderRadius: 24, paddingHorizontal: t.space[4], paddingTop: 11, paddingBottom: 11, borderWidth: 1.5, borderColor: typing ? t.colors.focus : 'transparent', backgroundColor: t.colors.surfaceRaised, color: t.colors.text, fontFamily: t.fonts.body, fontSize: 16 }}
            />
            <PressableScale
              onPress={() => onSend(caption)}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={sending ? tr('chats.uploadingPhoto') : tr('chats.send')}
              accessibilityState={{ busy: sending, disabled: sending }}
              testID="chat-photo-send"
              scaleTo={t.motion.scale.tab}
              style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary }}
            >
              {sending ? <Loader size="small" color={t.colors.onPrimary} /> : <Icon name="send" size={22} color={t.colors.onPrimary} />}
            </PressableScale>
          </View>
        </View>
      }
    >
      {shown ? <Image testID="chat-photo-preview" source={{ uri: shown.uri }} style={{ width: wide, height: Math.min(wide * shape, height * 0.45), borderRadius: t.radius.card, backgroundColor: t.colors.surfaceRaised }} contentFit={wide * shape > height * 0.45 ? 'contain' : 'cover'} accessibilityLabel={tr('chats.photo')} accessibilityIgnoresInvertColors /> : null}
    </Sheet>
  );
}
