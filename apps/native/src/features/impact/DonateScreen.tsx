import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { errorMessage } from '@/core/errors';
import { openLink } from '@/core/links';
import { BackButton, Button, FactRow, Screen, Text, useTheme } from '@/ui';
import { BlockTitle } from '../experiences/TabTopBar';
import { tripWhatsApp, useSite } from '../travel/data';
import { donationAccounts, useProjects } from './data';
import { Loader } from '@/ui/Loader';

/**
 * Donate (Android): the same steps as the website's donate page. The app
 * takes no payment: it shows the donation accounts set in Payment settings
 * (bank transfer), then the giver sends their confirmation on WhatsApp and
 * the team checks it. On iPhone, Donate opens the website instead (Apple
 * only allows in-app giving for approved nonprofits).
 */
export function DonateScreen({ projectSlug }: { projectSlug?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const site = useSite();
  const projects = useProjects();
  const settings = site.data?.settings;
  const accounts = donationAccounts(site.data);
  const project = projectSlug ? projects.data?.find((p) => p.slug === projectSlug) : undefined;
  const confirmWa = tripWhatsApp(site.data, null, 'donation');
  const askWa = tripWhatsApp(site.data, null, 'general');
  const back = () => (router.canGoBack() ? router.back() : router.replace('/impact'));

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <BackButton onPress={back} />
        <Text variant="title" accessibilityRole="header" style={{ flex: 1 }}>{tr('donate.title')}</Text>
      </View>
      {settings?.impact?.donationIntro ? <Text tone="muted">{settings.impact.donationIntro}</Text> : null}
      {project ? <Text weight="semibold">{tr('donate.givingTo', { title: project.title })}</Text> : null}

      {settings && !settings.impact?.donationAccountConfirmed ? (
        <View style={{ borderRadius: 14, padding: t.space[4], gap: t.space[2], backgroundColor: t.colors.surfaceRaised }}>
          <Text weight="bold">{tr('donate.beforeTitle')}</Text>
          <Text>{tr('donate.beforeBody')}</Text>
          {askWa ? <Button label={tr('donate.askFirst')} variant="secondary" onPress={() => void openLink(askWa, router)} /> : null}
        </View>
      ) : null}

      <Step title={tr('donate.step1')}>
        {site.isPending ? (
          <Loader color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        ) : site.isError && !site.data ? (
          <View testID="donate-load-error" style={{ gap: t.space[2], paddingTop: t.space[2] }}>
            <Text>{errorMessage(site.error)}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void site.refetch()} />
          </View>
        ) : accounts.length === 0 ? (
          <Text>{tr('donate.noAccounts')}</Text>
        ) : (
          accounts.map((a) => (
            <View key={a.id} style={{ gap: t.space[2], paddingTop: t.space[2] }}>
              <Text variant="heading" weight="bold">{a.name}</Text>
              {a.accountName ? <Detail label={tr('donate.accountName')} value={a.accountName} /> : null}
              {a.accountNumber ? <Detail label={tr('donate.accountNumber')} value={a.accountNumber} mono /> : null}
              {a.provider ? <Text tone="muted">{tr('donate.provider', { provider: a.provider })}</Text> : null}
              {a.extraDetails ? <Text tone="muted">{a.extraDetails}</Text> : null}
              {a.instructions ? <Text>{a.instructions}</Text> : null}
              {a.referenceFormat ? <Text tone="muted">{tr('donate.reference', { format: a.referenceFormat })}</Text> : null}
            </View>
          ))
        )}
        <Text variant="caption" tone="muted">{tr('donate.noCards')}</Text>
      </Step>

      <Step title={tr('donate.step2')}>
        <Text>{tr('donate.confirmBody')}</Text>
        {confirmWa ? <Button label={tr('donate.sendConfirmation')} onPress={() => void openLink(confirmWa, router)} testID="donate-confirm" /> : null}
      </Step>

      {settings?.impact?.donationUse ? <FactRow icon="hand-heart" title={tr('donate.whereTitle')} sub={settings.impact.donationUse} /> : null}
      <FactRow icon="landmark" title={tr('donate.whoTitle')} sub={tr('donate.whoBody')} />
    </Screen>
  );
}

/** One step: its name, then what to do. */
function Step({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, padding: t.space[4], gap: t.space[3] }}>
      <BlockTitle>{title}</BlockTitle>
      {children}
    </View>
  );
}

/** One account detail; long-press the value to copy it. */
function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  return (
    <View style={{ borderRadius: 12, padding: t.space[3], backgroundColor: t.colors.surfaceRaised }}>
      <Text variant="caption" weight="semibold" tone="muted">{label}</Text>
      <Text variant="heading" weight="bold" selectable style={mono ? { fontVariant: ['tabular-nums'], letterSpacing: 0.5 } : undefined}>{value}</Text>
      <Text variant="caption" tone="muted">{tr('donate.holdToCopy')}</Text>
    </View>
  );
}
