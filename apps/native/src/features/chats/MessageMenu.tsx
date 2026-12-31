import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, Text, haptics, useOverlayMotion, useTheme, type IconName } from '@/ui';

export interface MessageAction {
  key: string;
  label: string;
  /** 'reply' is not in the app's icon set, so it is drawn from the set the top bars use. */
  icon: IconName | 'reply';
  danger?: boolean;
  onPress: () => void;
}

/**
 * The message under the finger lifts off the page, with what can be done to it right below.
 * The menu closes first, then the action runs, as in ActionSheet.
 */
export function MessageMenu({ visible, mine, preview, actions, onClose }: { visible: boolean; mine: boolean; preview: ReactNode; actions: MessageAction[]; onClose: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { height } = useWindowDimensions();
  const { mounted, reduce, scrim, panel } = useOverlayMotion(visible);
  const veil = useAnimatedStyle(() => ({ opacity: scrim.value * 0.94 }));
  const lift = useAnimatedStyle(() => ({ opacity: panel.value, transform: reduce ? [] : [{ scale: 0.94 + panel.value * 0.06 }] }), [reduce]);
  // What it shows stays while it fades away.
  const last = useRef({ mine, preview, actions });
  if (visible) last.current = { mine, preview, actions };
  useEffect(() => {
    if (visible) haptics.impactLight();
  }, [visible]);
  if (!mounted) return null;
  const now = last.current;
  const side = now.mine ? 'flex-end' : 'flex-start';
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose} testID="message-menu-modal">
      <View style={{ flex: 1 }} onAccessibilityEscape={onClose} pointerEvents={visible ? 'auto' : 'none'}>
        <Animated.View aria-hidden style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.background }, veil]} />
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.close')} testID="message-menu-close" style={StyleSheet.absoluteFill} />
        <SafeAreaView style={{ flex: 1, justifyContent: 'center' }} pointerEvents="box-none">
          <Animated.View accessibilityViewIsModal pointerEvents="box-none" testID="message-menu" style={[{ paddingHorizontal: t.space[3], gap: t.space[2] }, lift]}>
            <View aria-hidden pointerEvents="none" style={{ maxHeight: Math.round(height * 0.48), overflow: 'hidden' }}>{now.preview}</View>
            <View style={{ width: 250, alignSelf: side, borderRadius: t.radius.card, overflow: 'hidden', backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
              {now.actions.map((a, i) => {
                const ink = a.danger ? t.colors.danger : t.colors.text;
                return (
                  <Pressable
                    key={a.key}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    testID={`chat-menu-${a.key}`}
                    onPress={() => {
                      onClose();
                      a.onPress();
                    }}
                    style={({ pressed }) => ({ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderTopColor: t.colors.border, backgroundColor: pressed ? t.colors.surfaceRaised : 'transparent' })}
                  >
                    <Text weight="semibold" numberOfLines={1} style={{ flex: 1, color: ink }}>{a.label}</Text>
                    {a.icon === 'reply' ? <Ionicons name="arrow-undo-outline" size={21} color={ink} /> : <Icon name={a.icon} size={21} color={ink} />}
                  </Pressable>
                );
              })}
            </View>
          </Animated.View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
