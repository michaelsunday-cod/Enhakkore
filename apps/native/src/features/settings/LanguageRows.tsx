import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { LANGUAGES } from '@/core/i18n';
import { useSession } from '@/core/session/SessionProvider';
import { setLanguage } from '@/core/settings/language';
import { RowGroup } from '@/features/account/MenuRow';
import { Icon, Text, useTheme } from '@/ui';

/** The app's language: one row each in its own words, a tick on the chosen one. Applies at once and is saved to the account. */
export function LanguageRows() {
  const { t: tr, i18n } = useTranslation();
  const t = useTheme();
  const { status } = useSession();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={tr('me.language')} style={{ gap: t.space[2], marginTop: t.space[2] }}>
      <RowGroup title={tr('me.language')} testID="settings-language">
        {LANGUAGES.map((lang) => {
          const on = i18n.language === lang.code;
          return (
            <Pressable
              key={lang.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => void setLanguage(lang.code, status === 'signedIn')}
              testID={`language-${lang.code}`}
              style={({ pressed }) => ({ minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], backgroundColor: pressed ? t.colors.surfaceRaised : 'transparent' })}
            >
              <Icon name="globe" size={22} />
              <Text weight={on ? 'bold' : 'medium'} style={{ flex: 1 }}>
                {lang.nativeName}
                {lang.status === 'review' ? ` · ${tr('me.languageBeta')}` : ''}
              </Text>
              {on ? <Icon name="check" size={20} /> : null}
            </Pressable>
          );
        })}
      </RowGroup>
      <Text variant="caption" tone="faint">{tr('me.languageNote')}</Text>
    </View>
  );
}
