import { BRAND_GROUND, BRAND_ON_GROUND } from '@enhakkore/shared';
import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Platform, ScrollView, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage } from '@/core/errors';
import { useSession } from '@/core/session/SessionProvider';
import { ProviderButtons } from '@/features/auth/ProviderButtons';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@/features/auth/providers';
import { signInFailure } from '@/features/auth/signInFlow';
import { Button, OfflineBanner, Text, TextField, useTheme } from '@/ui';
import { BrandMarkIn } from '@/ui/Logo';
import { useRiseIn } from '@/ui/motion';
import type { TextFieldHandle } from '@/ui/TextField';

/** The widest the card gets, on tablets and the web. */
const CARD_MAX = 440;

const codeDigits = (text: string) => text.replace(/\D/g, '').slice(0, 6);

/**
 * Black in every theme, like the icon and the opening: the mark gathers, one line says what
 * Enhakkore is for, and a single card holds everything there is to do. The email form is there
 * from the start (no extra tap), then Google and Apple once they work, then a new account.
 */
export default function SignInScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextFieldHandle>(null);
  const heroIn = useRiseIn(1);
  const cardIn = useRiseIn(3);

  // What is in the boxes right now. On a busy phone the last letters and a tap can arrive together, before the
  // form has redrawn with them, and a right password would be refused.
  const latest = useRef({ email: '', password: '', code: '' });
  const typeEmail = (v: string) => { latest.current.email = v; setEmail(v); };
  const typePassword = (v: string) => { latest.current.password = v; setPassword(v); };
  const typeCode = (v: string) => { latest.current.code = codeDigits(v); setCode(codeDigits(v)); };

  // `typed` is the box's own text, which the keyboard's Go hands over.
  const submit = async (typed: { password?: string; code?: string } = {}) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(latest.current.email.trim(), typed.password ?? latest.current.password, needsCode ? (typed.code ?? latest.current.code).trim() : undefined);
    } catch (e) {
      const outcome = signInFailure(e, needsCode);
      if (outcome.kind === 'needsCode') setNeedsCode(true);
      else setError(outcome.message);
    } finally {
      setBusy(false);
    }
  };

  const startWith = async (provider: SignInProvider) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await provider.start();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // On phones the focused field stays clear of the keyboard; browsers already do that themselves.
  const Scroller = Platform.OS === 'web' ? ScrollView : KeyboardAwareScrollView;

  return (
    <View style={{ flex: 1, backgroundColor: BRAND_GROUND }}>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
        <OfflineBanner />
        <Scroller
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          {...(Platform.OS === 'web' ? {} : { bottomOffset: theme.space[6] })}
          contentContainerStyle={{ flexGrow: 1, padding: theme.space[3], gap: theme.space[5], alignItems: 'center' }}
        >
          <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: theme.space[4], paddingVertical: theme.space[6] }}>
            <View accessible accessibilityRole="image" accessibilityLabel={t('common.appName')}>
              <BrandMarkIn size={104} color={BRAND_ON_GROUND} />
            </View>
            <Animated.View style={heroIn}>
              <Text variant="display" center accessibilityRole="header" testID="sign-in-headline" style={{ color: BRAND_ON_GROUND, fontSize: 36, lineHeight: 40, letterSpacing: -1, maxWidth: 320 }}>
                {t('auth.headline')}
              </Text>
            </Animated.View>
          </View>

          <Animated.View
            style={[
              {
                alignSelf: 'center',
                width: '100%',
                maxWidth: CARD_MAX,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.sheet,
                padding: theme.space[5],
                gap: theme.space[4],
              },
              cardIn,
            ]}
          >
            <TextField
              testID="sign-in-email"
              label={t('auth.email')}
              value={email}
              onChangeText={typeEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={(e) => {
                typeEmail(e.nativeEvent.text);
                passwordRef.current?.focus();
              }}
            />
            <TextField
              ref={passwordRef}
              testID="sign-in-password"
              label={t('auth.password')}
              value={password}
              onChangeText={typePassword}
              secret
              showLabel={t('auth.showPassword')}
              hideLabel={t('auth.hidePassword')}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType={needsCode ? 'next' : 'go'}
              onSubmitEditing={needsCode ? undefined : (e) => void submit({ password: (latest.current.password = e.nativeEvent.text) })}
            />
            {needsCode ? (
              <View style={{ gap: theme.space[2] }}>
                <Text variant="heading">{t('auth.twoFactorTitle')}</Text>
                <Text tone="muted">{t('auth.twoFactorBody')}</Text>
                <TextField
                  label={t('auth.code')}
                  testID="two-factor-code"
                  value={code}
                  onChangeText={typeCode}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  autoFocus
                  returnKeyType="go"
                  onSubmitEditing={(e) => void submit({ code: codeDigits(e.nativeEvent.text) })}
                />
              </View>
            ) : null}
            {error ? (
              <Text tone="danger" accessibilityLiveRegion="polite" testID="sign-in-error">
                {error}
              </Text>
            ) : null}
            <Button label={t('auth.signIn')} onPress={() => void submit()} loading={busy} disabled={!email || !password || (needsCode && code.length !== 6)} />
            <ProviderButtons providers={SIGN_IN_PROVIDERS} disabled={busy} onStart={startWith} />
            <Link href="/sign-up" asChild>
              <Button label={t('auth.signUp')} variant="secondary" />
            </Link>
            <Link href="/forgot" asChild>
              <Button label={t('auth.forgot')} variant="ghost" size="sm" />
            </Link>
          </Animated.View>
        </Scroller>
      </SafeAreaView>
    </View>
  );
}
