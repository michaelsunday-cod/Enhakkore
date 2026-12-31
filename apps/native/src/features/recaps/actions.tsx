import type { Recap, RecapPage, RecapReaction } from '@enhakkore/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Share } from 'react-native';
import { api } from '@/core/api';
import { WEBSITE_URL } from '@/core/config/env';
import { errorMessage } from '@/core/errors';
import { ReportSheet } from '@/ui/ReportSheet';
import { askFirst } from '@/ui/useConfirm';
import { CHAT_REPORT_REASONS } from '../chats/safety';
import { agoParts, toggleReaction } from './data';

/** How long ago, in the member's language. */
export function useAgo() {
  const { t: tr, i18n } = useTranslation();
  return (iso: string) => {
    const p = agoParts(iso);
    if ('date' in p) return p.date.toLocaleDateString(i18n.language === 'sw' ? 'sw-TZ' : 'en-GB', { day: 'numeric', month: 'short' });
    return tr(`recaps.ago.${p.key}`, { count: p.count });
  };
}

/** What a member can do with a recap (react, share, report, remove, put back), the same on its card and in full screen. */
export function useRecapActions(recap: Recap, onRemoved?: () => void) {
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const [state, setState] = useState({ reactions: recap.reactions, mine: recap.mine });
  // The same recap can be on two pages at once (its card and the full screen): both follow the saved list.
  useEffect(() => setState({ reactions: recap.reactions, mine: recap.mine }), [recap.reactions, recap.mine]);
  const [note, setNote] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  // A moderator opening a recap they hid sees that it is hidden and can put it back (Repair 6 follow-up).
  const [hidden, setHidden] = useState(recap.status === 'HIDDEN');
  const [canRestore, setCanRestore] = useState(!!recap.canRestore);
  const reasons = useReportReasons();
  const webUrl = `${WEBSITE_URL}${recap.href ?? `/recaps/${recap.id}`}`;
  const who = recap.author.username ?? recap.author.name;

  const react = async (emoji: RecapReaction) => {
    const before = state;
    setState(toggleReaction(state.reactions, state.mine, emoji));
    try {
      const saved = await api.recaps.react(recap.id, emoji, recap.activity.slug);
      setState(saved);
      qc.setQueriesData<{ pages?: RecapPage[] }>({ queryKey: ['recaps'] }, (old) =>
        Array.isArray(old?.pages) ? { ...old, pages: old.pages.map((p) => (p?.items ? { ...p, items: p.items.map((r) => (r.id === recap.id ? { ...r, ...saved } : r)) } : p)) } : old,
      );
    } catch {
      setState(before);
      setNote(tr('recaps.reactError'));
    }
  };
  const share = () => void Share.share({ message: `${tr('recaps.shareText', { name: who, title: recap.activity.title })}\n${webUrl}`, url: webUrl, title: recap.activity.title });
  const remove = () =>
    askFirst(tr('recaps.removeTitle'), tr('recaps.removeBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('recaps.remove'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.recaps.remove(recap.id);
            await qc.invalidateQueries({ queryKey: ['recaps'] });
            onRemoved?.();
          } catch (error) {
            setNote(errorMessage(error));
          }
        },
      },
    ]);
  const restore = () =>
    Alert.alert(tr('recaps.restoreTitle'), tr('recaps.restoreBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('recaps.restore'),
        onPress: async () => {
          try {
            await api.recaps.restore(recap.id);
            setHidden(false);
            setCanRestore(false);
            setNote(tr('recaps.restored'));
            await qc.invalidateQueries({ queryKey: ['recaps'] });
          } catch (error) {
            setNote(errorMessage(error));
          }
        },
      },
    ]);
  // Someone else's recap: Report (and Remove, for a moderator) in one menu. One's own: Remove, as before.
  // A hidden recap a moderator may put back: Put back only.
  const menu = () =>
    canRestore
      ? restore()
      : recap.canReport
        ? askFirst(tr('report.menu'), undefined, [
            { text: tr('happening.report'), style: 'destructive' as const, onPress: () => setReporting(true) },
            ...(recap.canDelete ? [{ text: tr('recaps.remove'), style: 'destructive' as const, onPress: remove }] : []),
            { text: tr('common.cancel'), style: 'cancel' as const },
          ])
        : remove();
  const hasMenu = canRestore || (!hidden && (recap.canDelete || !!recap.canReport));
  const sheet = (
    <ReportSheet
      visible={reporting}
      title={tr('happening.report')}
      body={tr('report.body')}
      reasons={reasons}
      onClose={() => setReporting(false)}
      onSubmit={async (reason) => {
        await api.report('RECAP', recap.id, reason, recap.activity.slug);
        Alert.alert(tr('report.thanksTitle'), tr('report.thanksBody'));
      }}
    />
  );
  return { state, react, share, menu, hasMenu, canRestore, hidden, note, who, sheet };
}

/** The same five reasons as reporting a chat message: shown in the member's language, sent in English. */
export function useReportReasons() {
  const { t: tr } = useTranslation();
  return useMemo(() => CHAT_REPORT_REASONS.map((key) => ({ key, label: tr(`report.reason.${key}`), sendAs: tr(`report.reason.${key}`, { lng: 'en' }) })), [tr]);
}
