import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, type TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { Button, Card, OfflineBanner, Text, useTheme } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { RecapCard } from './RecapCard';
import { CommentComposer, CommentList, CommentReport, useRecapComments } from './RecapComments';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/** One recap with its comments (read, write, remove your own). `activity` comes from the link that opened it. */
export function RecapScreen({ id, activity }: { id: string; activity?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const recap = useQuery({ queryKey: ['recap', id], queryFn: () => api.recaps.get(id, activity) });
  const state = useRecapComments(id, activity);
  const pull = usePullRefresh(async () => {
    await Promise.all([recap.refetch(), state.comments.refetch()]);
  });
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="recap-screen">
      <OfflineBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
        <BackButton />
        <Text variant="title" accessibilityRole="header">{tr('recaps.one')}</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ padding: t.space[4], gap: t.space[3] }} keyboardShouldPersistTaps="handled">
          {recap.data ? (
            <RecapCard recap={recap.data} onOpen={() => box.current?.focus()} onRemoved={() => router.back()} />
          ) : recap.isError ? (
            <Card>
              <Text>{errorMessage(recap.error)}</Text>
              <Button label={tr('common.retry')} variant="secondary" onPress={() => void recap.refetch()} testID="recap-retry" />
            </Card>
          ) : (
            <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
          )}
          {recap.data ? (
            <CommentList state={state} onReport={setReporting} />
          ) : null}
        </ScrollView>
        {recap.data ? (
          <View style={{ padding: t.space[3], borderTopWidth: 1, borderTopColor: t.colors.border }}>
            <CommentComposer state={state} inputRef={box} />
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <CommentReport commentId={reporting} activity={activity ?? recap.data?.activity.slug} onClose={() => setReporting(null)} />
    </SafeAreaView>
  );
}
