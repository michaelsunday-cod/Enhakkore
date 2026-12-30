import { PROVIDER_MARKS } from '@enhakkore/shared';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text, useTheme } from '@/ui';
import { PressableScale } from '@/ui/PressableScale';
import type { SignInProvider } from './providers';

/** "or continue with", then Google and Apple side by side. Nothing at all while neither works. */
export function ProviderButtons({ providers, disabled, onStart }: { providers: SignInProvider[]; disabled?: boolean; onStart: (p: SignInProvider) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const c = theme.colors;
  if (!providers.length) return null;
  const line = { flex: 1, height: 1, backgroundColor: c.border };
  return (
    <View style={{ gap: theme.space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[3] }}>
        <View style={line} />
        <Text variant="caption" tone="muted">{t('auth.orWith')}</Text>
        <View style={line} />
      </View>
      <View style={{ flexDirection: 'row', gap: theme.space[2] }}>
        {providers.map((p) => {
          const mark = PROVIDER_MARKS[p.id];
          return (
            <PressableScale
              key={p.id}
              testID={`sign-in-${p.id}`}
              accessibilityLabel={t(p.id === 'google' ? 'auth.withGoogle' : 'auth.withApple')}
              disabled={disabled}
              onPress={() => onStart(p)}
              containerStyle={{ flex: 1 }}
              style={{ height: 48, borderRadius: theme.radius.field, borderWidth: 1, borderColor: c.borderControl, alignItems: 'center', justifyContent: 'center' }}
            >
              <Svg width={22} height={22} viewBox={mark.viewBox}>
                {mark.paths.map((path) => (
                  <Path key={path.d} d={path.d} fill={path.fill ?? c.text} />
                ))}
              </Svg>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}
