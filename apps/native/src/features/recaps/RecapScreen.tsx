import type { RecapComment } from '@enhakkore/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { Avatar } from '@/features/chats/Avatar';
import { Button, Card, OfflineBanner, Text, useTheme } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { absolute } from '../impact/data';
import { memberPath } from '../members/data';
import { RecapCard, useAgo, useReportReasons } from './RecapCard';
import { ReportSheet } from '@/ui/ReportSheet';
import { heldForReview } from '@/features/moderation/HeldPostSheet';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { askFirst } from '@/ui/useConfirm';

/** One recap with its comments (read, write, remove your own). `activity` comes from the link that opened it. */
export function RecapScreen({ id, activity }: { id: string; activity?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const ago = useAgo();
  const recap = useQuery({ queryKey: ['recap', id], queryFn: () => api.recaps.get(id, activity) });
  const comments = useQuery({ queryKey: ['recap', id, 'comments'], queryFn: () => api.recaps.comments(id, activity) });
  const pull = usePullRefresh(async () => {
    await Promise.all([recap.refetch(), comments.refetch()]);
  });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const reasons = useReportReasons();

  const setList = (next: (list: RecapComment[]) => RecapComment[]) => {
    qc.setQueryData<RecapComment[]>(['recap', id, 'comments'], (cur) => next(cur ?? []));
    void qc.invalidateQueries({ queryKey: ['recap', id], exact: true });
    void qc.invalidateQueries({ queryKey: ['recaps'] });
  };
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      const c = await api.recaps.comment(id, body, activity);
      setText('');
      // Held for a moderator: not shown in the list until it is approved.
      if (heldForReview(c)) return;
      setList((list) => [...list, c]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const askRemove = (commentId: string) =>
    askFirst(tr('recaps.removeCommentTitle'), undefined, [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('recaps.removeComment'), style: 'destructive', onPress: () => void remove(commentId) },
    ]);
  const remove = async (commentId: string) => {
    try {
      await api.recaps.removeComment(id, commentId);
      setList((list) => list.filter((c) => c.id !== commentId));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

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
            <View style={{ gap: t.space[2] }} testID="recap-comment-list">
              <Text weight="bold" accessibilityRole="header">{tr('recaps.comments')}</Text>
              {!comments.data && comments.isError ? (
                <Card>
                  <Text>{errorMessage(comments.error)}</Text>
                  <Button label={tr('common.retry')} variant="secondary" onPress={() => void comments.refetch()} testID="recap-comments-retry" />
                </Card>
              ) : !comments.data ? (
                <Loader color={t.colors.primary} />
              ) : comments.data.length ? (
                comments.data.map((c) => {
                  const profile = memberPath(c.author.username);
                  return (
                    <View key={c.id} style={{ flexDirection: 'row', gap: t.space[2] }}>
                      <Pressable disabled={!profile} onPress={() => profile && router.push(profile)} accessibilityRole={profile ? 'link' : undefined}>
                        <Avatar name={c.author.username ?? c.author.name} uri={absolute(c.author.avatarUrl)} size={32} />
                      </Pressable>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text>
                          <Text weight="bold">{c.author.username ?? c.author.name}</Text>
                          {`  ${c.body}`}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: t.space[3] }}>
                          <Text variant="caption" tone="faint">{ago(c.createdAt)}</Text>
                          {c.canDelete ? (
                            <Pressable onPress={() => askRemove(c.id)} accessibilityRole="button" hitSlop={8} testID="recap-comment-remove">
                              <Text variant="caption" tone="danger" style={{ textDecorationLine: 'underline' }}>{tr('recaps.removeComment')}</Text>
                            </Pressable>
                          ) : null}
                          {c.canReport ? (
                            <Pressable onPress={() => setReporting(c.id)} accessibilityRole="button" hitSlop={8} testID="recap-comment-report">
                              <Text variant="caption" tone="danger" style={{ textDecorationLine: 'underline' }}>{tr('happening.report')}</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text tone="muted">{tr('recaps.noComments')}</Text>
              )}
            </View>
          ) : null}
        </ScrollView>
        {recap.data ? (
          <View style={{ padding: t.space[3], gap: 4, borderTopWidth: 1, borderTopColor: t.colors.border }}>
            {error ? <Text variant="caption" style={{ color: t.colors.danger }} accessibilityLiveRegion="polite">{error}</Text> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
              <TextInput
                ref={box}
                value={text}
                onChangeText={setText}
                maxLength={1000}
                placeholder={tr('recaps.addComment')}
                placeholderTextColor={t.colors.textFaint}
                accessibilityLabel={tr('recaps.addComment')}
                style={{ flex: 1, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 16, color: t.colors.text, backgroundColor: t.colors.surface }}
                testID="recap-comment-input"
              />
              <Button label={tr('recaps.post')} full={false} disabled={!text.trim()} loading={busy} onPress={() => void send()} testID="recap-comment-send" />
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <ReportSheet
        visible={!!reporting}
        title={tr('happening.report')}
        body={tr('report.body')}
        reasons={reasons}
        onClose={() => setReporting(null)}
        onSubmit={async (reason) => {
          await api.report('RECAP_COMMENT', reporting!, reason, activity ?? recap.data?.activity.slug);
          Alert.alert(tr('report.thanksTitle'), tr('report.thanksBody'));
        }}
      />
    </SafeAreaView>
  );
}
