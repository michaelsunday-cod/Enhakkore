import type { RecapComment } from '@enhakkore/api-client';
import { isHeldPostReply, type HeldPostReply } from '@enhakkore/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, TextInput, View } from 'react-native';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { Avatar } from '@/features/chats/Avatar';
import { showHeldPost } from '@/features/moderation/HeldPostSheet';
import { Button, Card, Loader, ReportSheet, Sheet, Text, useTheme } from '@/ui';
import { askFirst } from '@/ui/useConfirm';
import { absolute } from '../impact/data';
import { memberPath } from '../members/data';
import { useAgo, useReportReasons } from './actions';

/** A recap's comments: the list, writing one and removing one. `held` shows that a comment waits for a moderator. */
export function useRecapComments(id: string, activity: string | undefined, { enabled = true, held = showHeldPost }: { enabled?: boolean; held?: (reply: HeldPostReply) => void } = {}) {
  const qc = useQueryClient();
  const comments = useQuery({ queryKey: ['recap', id, 'comments'], queryFn: () => api.recaps.comments(id, activity), enabled });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      if (isHeldPostReply(c)) return held(c);
      setList((list) => [...list.filter((x) => x.id !== c.id), c]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (commentId: string) => {
    try {
      await api.recaps.removeComment(id, commentId);
      setList((list) => list.filter((c) => c.id !== commentId));
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return { comments, text, setText, busy, error, send, remove };
}
type Comments = ReturnType<typeof useRecapComments>;

/** `inSheet`: the "Remove this comment?" question is asked in the row, as an iPhone shows one window at a time. */
export function CommentList({ state, inSheet = false, onReport, onProfile }: { state: Comments; inSheet?: boolean; onReport: (commentId: string) => void; onProfile?: (open: () => void) => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const ago = useAgo();
  const { comments, remove } = state;
  const [removing, setRemoving] = useState<string | null>(null);
  const openProfile = (path: NonNullable<ReturnType<typeof memberPath>>) => {
    const open = () => router.push(path);
    if (onProfile) onProfile(open);
    else open();
  };
  const askRemove = (commentId: string) =>
    inSheet
      ? setRemoving(commentId)
      : askFirst(tr('recaps.removeCommentTitle'), undefined, [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('recaps.removeComment'), style: 'destructive', onPress: () => void remove(commentId) },
        ]);
  return (
    <View style={{ gap: inSheet ? t.space[4] : t.space[2] }} testID="recap-comment-list">
      {inSheet ? null : <Text weight="bold" accessibilityRole="header">{tr('recaps.comments')}</Text>}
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
              <Pressable disabled={!profile} onPress={() => profile && openProfile(profile)} accessibilityRole={profile ? 'link' : undefined}>
                <Avatar name={c.author.username ?? c.author.name} uri={absolute(c.author.avatarUrl)} size={32} />
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text>
                  <Text weight="bold">{c.author.username ?? c.author.name}</Text>
                  {`  ${c.body}`}
                </Text>
                {removing === c.id ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[3] }} accessibilityLiveRegion="polite">
                    <Text variant="caption" weight="semibold">{tr('recaps.removeCommentTitle')}</Text>
                    <Pressable onPress={() => setRemoving(null)} accessibilityRole="button" hitSlop={10} testID="recap-comment-keep">
                      <Text variant="caption" weight="semibold">{tr('common.cancel')}</Text>
                    </Pressable>
                    <Pressable onPress={() => { setRemoving(null); void remove(c.id); }} accessibilityRole="button" hitSlop={10} testID="recap-comment-remove-yes">
                      <Text variant="caption" weight="bold" tone="danger">{tr('recaps.removeComment')}</Text>
                    </Pressable>
                  </View>
                ) : (
                <View style={{ flexDirection: 'row', gap: t.space[3] }}>
                  <Text variant="caption" tone="faint">{ago(c.createdAt)}</Text>
                  {c.canDelete ? (
                    <Pressable onPress={() => askRemove(c.id)} accessibilityRole="button" hitSlop={8} testID="recap-comment-remove">
                      <Text variant="caption" tone="danger" style={{ textDecorationLine: 'underline' }}>{tr('recaps.removeComment')}</Text>
                    </Pressable>
                  ) : null}
                  {c.canReport ? (
                    <Pressable onPress={() => onReport(c.id)} accessibilityRole="button" hitSlop={8} testID="recap-comment-report">
                      <Text variant="caption" tone="danger" style={{ textDecorationLine: 'underline' }}>{tr('happening.report')}</Text>
                    </Pressable>
                  ) : null}
                </View>
                )}
              </View>
            </View>
          );
        })
      ) : (
        <Text tone="muted">{tr('recaps.noComments')}</Text>
      )}
    </View>
  );
}

export function CommentComposer({ state, inputRef }: { state: Comments; inputRef?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { text, setText, busy, error, send } = state;
  return (
    <View style={{ gap: 4 }}>
      {error ? <Text variant="caption" style={{ color: t.colors.danger }} accessibilityLiveRegion="polite">{error}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          maxLength={1000}
          placeholder={tr('recaps.addComment')}
          placeholderTextColor={t.colors.textFaint}
          accessibilityLabel={tr('recaps.addComment')}
          style={{ flex: 1, minWidth: 0, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 16, color: t.colors.text, backgroundColor: t.colors.surface }}
          testID="recap-comment-input"
        />
        <Button label={tr('recaps.post')} full={false} disabled={!text.trim()} loading={busy} onPress={() => void send()} testID="recap-comment-send" />
      </View>
    </View>
  );
}

export function CommentReport({ commentId, activity, onClose }: { commentId: string | null; activity: string | undefined; onClose: () => void }) {
  const { t: tr } = useTranslation();
  const reasons = useReportReasons();
  return (
    <ReportSheet
      visible={!!commentId}
      title={tr('happening.report')}
      body={tr('report.body')}
      reasons={reasons}
      onClose={onClose}
      onSubmit={async (reason) => {
        await api.report('RECAP_COMMENT', commentId!, reason, activity);
        Alert.alert(tr('report.thanksTitle'), tr('report.thanksBody'));
      }}
    />
  );
}

/** Long enough for the sheet to be gone before the next window opens: an iPhone shows one at a time. */
const SHEET_GONE = 450;

/** The comments over the recap, which stays in view above them. */
export function RecapCommentsSheet({ recapId, count, activity, visible, onClose }: { recapId: string; count: number; activity?: string; visible: boolean; onClose: () => void }) {
  const { t: tr } = useTranslation();
  const [reporting, setReporting] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const afterwards = (next: () => void) => {
    onClose();
    clearTimeout(timer.current);
    timer.current = setTimeout(next, SHEET_GONE);
  };
  const state = useRecapComments(recapId, activity, { enabled: visible, held: (reply) => afterwards(() => showHeldPost(reply)) });
  const total = state.comments.data?.length ?? count;
  return (
    <>
      <Sheet visible={visible} onClose={onClose} title={total ? tr('recaps.commentsCount', { count: total }) : tr('recaps.comments')} snap="half" keyboard footer={<CommentComposer state={state} />} testID="recap-comments-sheet">
        <CommentList state={state} inSheet onReport={(c) => afterwards(() => setReporting(c))} onProfile={afterwards} />
      </Sheet>
      <CommentReport commentId={reporting} activity={activity} onClose={() => setReporting(null)} />
    </>
  );
}
