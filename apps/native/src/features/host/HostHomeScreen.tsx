import { PLACE_ZONE } from '@/core/placeTime';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { sized } from '@/core/images';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage } from '@/core/errors';
import { Button, Card, Icon, IconButton, OfflineBanner, ScreenHeader, Text, useTheme } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { deleteDraft, hostKeys, readLocalCopy, useHostConfig, useHostDrafts, useMyListings, writeLocalCopy } from './data';
import { manageRoute } from '../account/hosting';
import { GROUPS, optionsIn, type Draft } from './form';
import { kindIcon } from './icons';
import { Sheet, tap } from './parts';
import { KindGrid } from './sheets';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { askFirst } from '@/ui/useConfirm';

const STATUS_TONE: Record<string, 'success' | 'default' | 'muted' | 'danger'> = {
  PUBLISHED: 'success',
  PENDING_REVIEW: 'default',
  PRIVATE: 'muted',
  DRAFT: 'muted',
  REJECTED: 'danger',
  CANCELLED: 'danger',
};

/** The states whose public page anyone can open. Anything else opens the organiser's own page. */
const PUBLIC = ['PUBLISHED', 'FULL', 'PAUSED', 'SOLD_OUT', 'COMPLETED', 'CANCELLED'];

/** Create & Host: start something new, pick up a draft, or see what you host. */
export function HostHomeScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const config = useHostConfig();
  const drafts = useHostDrafts();
  const mine = useMyListings();
  const pull = usePullRefresh(() => Promise.all([config.refetch(), drafts.refetch(), mine.refetch()]));
  const [group, setGroup] = useState<string | null>(null);
  const local = useMemo(() => {
    const c = readLocalCopy();
    // A phone-only copy that never reached the account (no draft id).
    return c && !c.draftId && c.f.optionKey ? c : null;
  }, []);

  const options = config.data?.options ?? [];
  const groups = GROUPS.map((g) => ({ ...g, options: optionsIn(options, g.key) })).filter((g) => g.options.length > 0);
  const inGroup = group ? optionsIn(options, group) : [];
  const labelFor = (key: string) => options.find((o) => o.key === key);

  const start = (kind: string) => {
    setGroup(null);
    router.push({ pathname: '/host/new', params: { kind } } as never);
  };
  const removeLocal = () =>
    askFirst(tr('host.home.deleteTitle'), tr('host.home.deleteBody', { title: local?.f.title || tr('host.untitled') }), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('host.home.delete'), style: 'destructive', onPress: () => { writeLocalCopy(null); router.replace('/host' as never); } },
    ]);
  const remove = (d: Draft) => {
    askFirst(tr('host.home.deleteTitle'), tr('host.home.deleteBody', { title: d.title || tr('host.untitled') }), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('host.home.delete'),
        style: 'destructive',
        onPress: () => {
          qc.setQueryData<Draft[]>(hostKeys.drafts, (cur) => cur?.filter((x) => x.id !== d.id));
          deleteDraft(d.id).catch((e) => {
            Alert.alert(errorMessage(e));
            void qc.invalidateQueries({ queryKey: hostKeys.drafts });
          });
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="host-home">
      <OfflineBanner />
      <ScreenHeader variant="compact" title={tr('host.title')} back />
      <ScrollView
        contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[1], gap: t.space[5], paddingBottom: t.space[10] }}
        refreshControl={<PullRefresh {...pull} />}
      >
        <View style={{ gap: 4 }}>
          <Text variant="title">{tr('host.home.headline')}</Text>
          <Text tone="muted">{tr('host.home.sub')}</Text>
        </View>

        {config.isError && !config.data ? (
          <Card>
            <Text>{tr('host.loadError')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void config.refetch()} />
          </Card>
        ) : !config.data ? (
          <Loader color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        ) : (
          <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden', backgroundColor: t.colors.surface }}>
            {groups.map((g, i) => {
              const only = g.options.length === 1 ? g.options[0]! : null;
              // Names a few of the kinds inside, so nobody has to open one to know.
              const under = only ? only.blurb : g.options.slice(0, 3).map((o) => o.label).join(', ');
              return (
                <Pressable
                  key={g.key}
                  onPress={() => {
                    tap();
                    if (only) start(only.key);
                    else setGroup(g.key);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`host.groups.${g.key}`)}
                  accessibilityHint={under || undefined}
                  testID={`host-group-${g.key}`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[4], minHeight: 72, paddingHorizontal: t.space[4], paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: t.colors.border, backgroundColor: pressed ? t.colors.surfaceRaised : undefined })}
                >
                  <Icon name={g.icon} size={26} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text variant="heading" weight="bold" numberOfLines={1}>{tr(`host.groups.${g.key}`)}</Text>
                    {under ? <Text variant="caption" tone="muted" numberOfLines={1}>{under}</Text> : null}
                  </View>
                  <Icon name="chevron-right" size={20} color={t.colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        )}

        {local ? (
          <Pressable onPress={() => router.push('/host/new?resume=local' as never)} accessibilityRole="button" testID="host-local" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: t.space[3], borderRadius: 16, borderWidth: 1, borderColor: t.colors.borderStrong }}>
            <Icon name="smartphone" size={20} />
            <View style={{ flex: 1 }}>
              <Text weight="semibold" numberOfLines={1}>{local.f.title || tr('host.untitled')}</Text>
              <Text variant="caption" tone="muted">{tr('host.home.localCopy')}</Text>
            </View>
            <IconButton danger icon="x" size="sm" label={tr('host.home.delete')} onPress={removeLocal} testID="host-local-delete" />
          </Pressable>
        ) : null}

        {drafts.data?.length ? (
          <View style={{ gap: t.space[2] }}>
            <Text variant="heading">{tr('host.home.drafts')}</Text>
            {drafts.data.map((d) => {
              const opt = labelFor(d.optionKey);
              return (
                <Pressable key={d.id} onPress={() => router.push({ pathname: '/host/new', params: { draft: d.id } } as never)} onLongPress={() => remove(d)} accessibilityRole="button" accessibilityHint={tr('host.home.draftHint')} testID={`host-draft-${d.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: t.space[3], borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
                  <View style={{ width: 44, height: 44, borderRadius: 12, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
                    {d.data.coverImage ? <Image source={{ uri: sized(d.data.coverImage, 44) }} style={{ width: 44, height: 44 }} contentFit="cover" /> : <Icon name={opt ? kindIcon(opt) : 'square-pen'} size={20} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text weight="semibold" numberOfLines={1}>{d.title || tr('host.untitled')}</Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>{[opt?.label, tr('host.home.edited', { when: new Date(d.updatedAt).toLocaleDateString() })].filter(Boolean).join(', ')}</Text>
                  </View>
                  <IconButton danger icon="trash-2" size="sm" label={tr('host.home.delete')} onPress={() => remove(d)} testID={`host-draft-delete-${d.id}`} />
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={{ gap: t.space[2] }}>
          <Text variant="heading">{tr('host.home.mine')}</Text>
          {mine.isLoading ? (
            <Loader color={t.colors.primary} />
          ) : mine.data?.length ? (
            mine.data.map((m) => (
              <Pressable key={`${m.type}-${m.id}`} onPress={() => router.push((PUBLIC.includes(m.status) ? m.url : manageRoute(m.type === 'EVENT' ? 'event' : 'activity', m.id)) as never)} accessibilityRole="link" testID={`host-mine-${m.slug}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: t.space[3], borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
                <View style={{ width: 44, height: 44, borderRadius: 12, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
                  {m.image ? <Image source={{ uri: sized(m.image, 44) }} style={{ width: 44, height: 44 }} contentFit="cover" /> : <Icon name={m.type === 'EVENT' ? 'calendar-days' : 'sparkles'} size={20} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text weight="semibold" numberOfLines={1}>{m.title}</Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>{[m.type === 'EVENT' ? tr('host.home.event') : tr('host.home.activity'), m.startsAt ? new Date(m.startsAt).toLocaleDateString(undefined, { timeZone: PLACE_ZONE }) : ''].filter(Boolean).join(', ')}</Text>
                </View>
                <Text variant="caption" weight="bold" tone={STATUS_TONE[m.status] ?? 'muted'}>{tr(`host.status.${m.status}`, { defaultValue: m.status })}</Text>
              </Pressable>
            ))
          ) : (
            <Text tone="muted">{tr('host.home.none')}</Text>
          )}
        </View>
      </ScrollView>

      <Sheet visible={!!group} title={group ? tr(`host.groups.${group}`) : ''} onClose={() => setGroup(null)} testID="host-group-sheet">
        <KindGrid options={inGroup} onPick={(o) => start(o.key)} />
      </Sheet>
    </SafeAreaView>
  );
}
