import { Pressable, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { useTheme } from './theme';

export interface SheetAction {
  key: string;
  label: string;
  icon: IconName;
  /** Red: block, report, delete. */
  danger?: boolean;
  onPress: () => void;
}

/**
 * A short menu in the app's own look, in place of the phone's grey pop-up: one full-width
 * row per action (icon + words, 56 points tall), red for the ones that cannot be undone.
 * The sheet is told to close, then the action runs; what the action opens waits for the sheet to be gone.
 */
export function ActionSheet({ visible, title, actions, onClose, testID = 'action-sheet' }: { visible: boolean; title?: string; actions: SheetAction[]; onClose: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} testID={testID}>
      <View style={{ gap: t.space[1] }}>
        {actions.map((a) => {
          const ink = a.danger ? t.colors.danger : t.colors.text;
          return (
            <Pressable
              key={a.key}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              testID={`${testID}-${a.key}`}
              onPress={() => {
                onClose();
                a.onPress();
              }}
              style={({ pressed }) => ({
                minHeight: 56,
                flexDirection: 'row',
                alignItems: 'center',
                gap: t.space[3],
                paddingHorizontal: t.space[3],
                borderRadius: t.radius.field,
                backgroundColor: pressed ? t.colors.surfaceRaised : 'transparent',
              })}
            >
              <Icon name={a.icon} size={22} color={ink} />
              <Text weight="semibold" style={{ color: ink, flex: 1 }}>
                {a.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}
