import type { ReactNode } from 'react';
import type { PrivacySwitches } from '@enhakkore/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import { api } from '@/core/api';
import { restorePush } from '@/core/push';
import { APP_BUILD, APP_VERSION } from '@/core/config/env';
import { errorMessage } from '@/core/errors';
import { MenuRow, RowGroup } from '@/features/account/MenuRow';
import { Button, Screen, Switch, Text, useTheme, useToast } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { StepUpCancelled } from '@enhakkore/shared';
import { AppearanceCard } from './AppearanceCard';
import { deviceKind, versionLabel } from './data';
import { LanguageRows } from './LanguageRows';
import { useStepUp } from './StepUpSheet';
import { Loader } from '@/ui/Loader';

/**
 * Settings, as on the website's Settings page: the look, the language, privacy
 * switches, blocked members, signed-in devices and changing the password (its own
 * screen). Notifications and Nearby have their own places in My Account.
 */
/** A labelled group of settings, as in My Account: a short heading, then its cards. */
function Group({ k, children }: { k: 'look' | 'safety' | 'signin' | 'about'; children: ReactNode }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <View style={{ gap: t.space[2] }} testID={`settings-group-${k}`}>
      <Text variant="label" tone="muted" accessibilityRole="header">
        {tr(`settings.group.${k}`)}
      </Text>
      {children}
    </View>
  );
}

export function SettingsScreen() {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const client = useQueryClient();
  const toast = useToast();
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const privacy = useQuery({ queryKey: ['settings', 'privacy'], queryFn: api.settings.privacy });
  const blocked = useQuery({ queryKey: ['settings', 'blocked'], queryFn: api.settings.blocked });
  const devices = useQuery({ queryKey: ['settings', 'devices'], queryFn: api.settings.devices });

  const toggle = useMutation({
    mutationFn: (patch: Partial<PrivacySwitches>) => api.settings.setPrivacy(patch),
    onMutate: async (patch) => {
      const before = client.getQueryData<PrivacySwitches>(['settings', 'privacy']);
      if (before) client.setQueryData(['settings', 'privacy'], { ...before, ...patch });
      return { before };
    },
    onError: (error, _patch, ctx) => {
      if (ctx?.before) client.setQueryData(['settings', 'privacy'], ctx.before);
      Alert.alert(tr('settings.title'), errorMessage(error));
    },
  });

  const run = async (action: () => Promise<unknown>, refresh: string, done?: string) => {
    try {
      await action();
      void client.invalidateQueries({ queryKey: ['settings', refresh] });
      if (done) toast.show({ message: done, tone: 'success', testID: 'settings-toast' });
    } catch (error) {
      // Closing the "confirm it's you" sheet is not an error.
      if (!(error instanceof StepUpCancelled)) Alert.alert(tr('settings.title'), errorMessage(error));
    }
  };
  // Signing other devices out needs a recent sign-in: the sheet asks for the password when the server says so.
  const { withStepUp, sheet: stepUpSheet } = useStepUp();
  const signOut = (id: string) =>
    run(() => withStepUp((headers) => api.settings.signOutDevice(id, headers)).then(() => restorePush().catch(() => undefined)), 'devices', tr(id === 'others' ? 'settings.signedOutOthers' : 'settings.signedOutOne'));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/me'));
  const switchRow = (key: keyof PrivacySwitches) => (
    <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[3], paddingHorizontal: t.space[4] }}>
      <View style={{ flex: 1 }}>
        <Text weight="medium">{tr(`settings.${key}.label`)}</Text>
        <Text variant="caption" tone="muted">{tr(`settings.${key}.body`)}</Text>
      </View>
      <Switch
        value={!!privacy.data?.[key]}
        disabled={!privacy.data}
        onValueChange={(on) => toggle.mutate({ [key]: on })}
        accessibilityLabel={tr(`settings.${key}.label`)}
        testID={`switch-${key}`}
      />
    </View>
  );
  /** Loading, or why it could not load, in the place of the rows. */
  const waiting = (query: { isError: boolean; error: unknown }) => (
    <View style={{ minHeight: 54, justifyContent: 'center', paddingHorizontal: t.space[4] }}>
      {query.isError ? <Text tone="muted">{errorMessage(query.error)}</Text> : <Loader color={t.colors.primary} />}
    </View>
  );
  /** A person or a device, what is known about it, and what can be done. */
  const personRow = (key: string, title: string, sub: string | null, action: ReactNode) => (
    <View key={key} style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingVertical: t.space[2], paddingHorizontal: t.space[4] }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text weight="medium">{title}</Text>
        {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
      </View>
      {action}
    </View>
  );
  const others = (devices.data?.items ?? []).filter((d) => !d.current);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <BackButton onPress={back} />
        <Text variant="title" accessibilityRole="header" style={{ flex: 1 }}>{tr('settings.title')}</Text>
      </View>

      <Group k="look">
        <AppearanceCard />
        <LanguageRows />
      </Group>

      <Group k="safety">
        <RowGroup>
          {privacy.isPending || privacy.isError ? waiting(privacy) : (['readReceipts', 'friendLocation'] as const).map(switchRow)}
          <MenuRow icon="shield-check" label={tr('me.items.privacy.label')} onPress={() => router.push('/account/privacy' as never)} testID="settings-profile-privacy" />
        </RowGroup>
        <Text variant="label" tone="muted" accessibilityRole="header" style={{ marginTop: t.space[2] }}>{tr('settings.blocked')}</Text>
        <RowGroup testID="settings-blocked">
          {!blocked.data
            ? waiting(blocked)
            : !blocked.data.length
              ? personRow('none', tr('settings.noBlocked'), null, null)
              : blocked.data.map((b) => personRow(b.userId, b.name, null, <Button label={tr('settings.unblock')} variant="ghost" full={false} onPress={() => void run(() => api.settings.unblock(b.userId), 'blocked')} />))}
        </RowGroup>
      </Group>

      <Group k="signin">
        <RowGroup>
          <MenuRow icon="lock" label={tr('settings.changePassword')} onPress={() => router.push('/account/password' as never)} testID="settings-change-password" />
        </RowGroup>
        <Text variant="label" tone="muted" accessibilityRole="header" style={{ marginTop: t.space[2] }}>{tr('settings.devices')}</Text>
        <RowGroup testID="settings-devices">
          {!devices.data
            ? waiting(devices)
            : (devices.data.items ?? []).map((d) =>
                personRow(
                  d.id,
                  `${tr(`settings.device.${deviceKind(d.userAgent)}`)}${d.current ? ` · ${tr('settings.thisDevice')}` : ''}`,
                  tr('settings.lastActive', { when: new Date(d.lastSeenAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }),
                  !d.current ? <Button label={tr('settings.signOutDevice')} variant="dangerOutline" size="sm" full={false} onPress={() => void signOut(d.id)} /> : null,
                ),
              )}
          {others.length > 1 ? <MenuRow icon="log-out" label={tr('settings.signOutOthers')} danger end={null} onPress={() => void signOut('others')} testID="settings-sign-out-others" /> : null}
        </RowGroup>
      </Group>

      <Group k="about">
        <RowGroup>
          <MenuRow icon="info" label={tr('settings.policies')} onPress={() => router.push('/legal')} testID="settings-policies" />
        </RowGroup>
        <Text variant="caption" tone="muted" style={{ textAlign: 'center' }} testID="settings-version">
          {versionLabel(tr, APP_VERSION, APP_BUILD)}
        </Text>
      </Group>
      {stepUpSheet}
    </Screen>
  );
}
