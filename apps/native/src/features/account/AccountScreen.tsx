import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { unsavedListing } from '@/features/host/data';
import { useSession } from '@/core/session/SessionProvider';
import { ActionSheet, Icon, IconButton, PressableScale, Screen, Text, useConfirm, usePullRefresh, useTheme } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { accountGroups, useUnreadCounts, type MenuItem } from './data';
import { useAccountCards } from './accountCards';
import { CardStack } from './CardStack';
import { MenuRow, RowGroup } from './MenuRow';
import { VerifyEmailCard } from './VerifyEmailCard';

/**
 * My Account: the member's cards in a stack, then the website's Account Centre in four
 * short groups. Every item is a phone screen; nothing here opens the website.
 */
export function AccountScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { user, signOut } = useSession();
  const router = useRouter();
  const counts = useUnreadCounts();
  const confirm = useConfirm();
  const { cards, reload } = useAccountCards(user);
  const refresh = usePullRefresh(() => Promise.all([reload(), counts.refetch()]));
  /** The group whose "More" is open. It stays set while the sheet closes, so its title does not jump. */
  const [more, setMore] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const groups = accountGroups(user);
  const open = (item: MenuItem) => router.push(item.app as Href);
  const nameOf = (item: MenuItem) => t(`me.items.${item.key}.label`);

  const confirmSignOut = async () => {
    if (await confirm({ title: t('me.signOutConfirm'), body: unsavedListing() ? `${t('me.signOutListing')}\n\n${t('me.privacy')}` : t('me.privacy'), confirmLabel: t('me.signOut'), destructive: true })) void signOut();
  };

  return (
    <Screen edges={['top', 'bottom']} refresh={refresh} testID="account-screen">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[2] }}>
        <BackButton />
        <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
          {t('me.title')}
        </Text>
        <IconButton icon="bell" label={t('me.items.notifications.label')} badge={counts.data?.unread} size="lg" onPress={() => router.push('/account/notifications')} testID="account-bell" />
      </View>

      <CardStack cards={cards} />

      <VerifyEmailCard />

      {groups.map((group) => (
        <RowGroup key={group.key} title={t(`me.groups.${group.key}`)} testID={`account-group-${group.key}`}>
          {group.items.map((item) => (
            <MenuRow
              key={item.key}
              icon={item.icon}
              label={nameOf(item)}
              count={item.key === 'notifications' ? counts.data?.unread : undefined}
              danger={item.danger}
              onPress={() => open(item)}
              testID={`menu-${item.key}`}
            />
          ))}
          {group.more.length ? (
            <MenuRow
              key="more"
              icon="ellipsis"
              label={t('me.more')}
              body={group.more.map(nameOf).join(', ')}
              onPress={() => {
                setMore(group.key);
                setMoreOpen(true);
              }}
              testID={`menu-more-${group.key}`}
            />
          ) : null}
        </RowGroup>
      ))}

      <PressableScale
        onPress={() => void confirmSignOut()}
        accessibilityRole="button"
        accessibilityLabel={t('me.signOut')}
        testID="account-sign-out"
        style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.space[2], borderRadius: theme.radius.card, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }}
      >
        <Icon name="log-out" size={20} color={theme.colors.danger} />
        <Text weight="semibold" tone="danger">
          {t('me.signOut')}
        </Text>
      </PressableScale>

      <ActionSheet
        visible={moreOpen}
        title={more ? t(`me.groups.${more}`) : undefined}
        onClose={() => setMoreOpen(false)}
        testID="account-more"
        actions={(groups.find((g) => g.key === more)?.more ?? []).map((item) => ({ key: item.key, label: nameOf(item), icon: item.icon, danger: item.danger, onPress: () => open(item) }))}
      />
    </Screen>
  );
}
