import { ONBOARDING_INTERESTS } from '@enhakkore/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { useSession } from '@/core/session/SessionProvider';
import { MIN_INTERESTS, skipOnboarding } from '@/features/onboarding/state';
import { WelcomeRing } from '@/features/onboarding/WelcomeRing';
import { Button, Screen, Text, useTheme } from '@/ui';

/**
 * Get started: the ring of people shows what there is to do, then the member picks what they like.
 * Done and Skip stay at the bottom, always in reach. Same interest list as the website's
 * onboarding; saved to the member's profile.
 */
export default function OnboardingScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const { user, setUser } = useSession();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (name: string) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      setUser(await api.me.update({ interests: picked }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    if (!user) return;
    skipOnboarding(user.id);
    setUser({ ...user }); // re-evaluates the route guard
  };

  // Big enough to enjoy, small enough that the first interests show under it.
  const ring = Math.round(Math.min(width - theme.space[5] * 2, height * 0.34, 320));

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Screen edges={['top']}>
        <WelcomeRing size={ring} />
        <Text variant="title" accessibilityRole="header">
          {t('onboarding.title')}
        </Text>
        <Text tone="muted">{t('onboarding.body')}</Text>
        {ONBOARDING_INTERESTS.map((group) => (
          <View key={group.title} style={{ gap: theme.space[2] }}>
            <Text variant="heading">{group.title}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] }}>
              {group.items.map((item) => {
                const on = picked.includes(item.name);
                return (
                  <Pressable
                    key={item.name}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={item.name}
                    onPress={() => toggle(item.name)}
                    style={{
                      minHeight: 40,
                      paddingHorizontal: theme.space[3],
                      borderRadius: theme.radius.pill,
                      borderWidth: 1,
                      borderColor: on ? theme.colors.primary : theme.colors.borderStrong,
                      backgroundColor: on ? theme.colors.primary : theme.colors.surface,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: theme.space[1],
                    }}
                  >
                    <Text variant="label">{item.emoji}</Text>
                    <Text variant="label" tone={on ? 'onPrimary' : 'default'}>
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </Screen>
      <SafeAreaView edges={['bottom']} style={{ borderTopWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }}>
        <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', padding: theme.space[3], gap: theme.space[2] }}>
          {error ? <Text tone="danger" accessibilityLiveRegion="polite">{error}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[2] }}>
            <Button label={t('onboarding.skip')} variant="ghost" size="sm" full={false} onPress={skip} />
            <Button
              label={picked.length >= MIN_INTERESTS ? t('onboarding.done') : t('onboarding.pickMore')}
              disabled={picked.length < MIN_INTERESTS}
              loading={busy}
              grow
              onPress={save}
            />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}
