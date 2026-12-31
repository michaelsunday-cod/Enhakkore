import { inviteLink } from '@enhakkore/shared';
import type { ReportTarget, SaveType } from '@enhakkore/api-client';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, Share, View } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { api } from '@/core/api';
import { useSession } from '@/core/session/SessionProvider';
import { AvatarStack, DetailHero, HeroButton, Icon, PressableScale, ReportSheet, Text, useTheme } from '@/ui';
import { useReducedMotion } from '@/ui/motion';
import { SectionTabs } from '@/ui/SectionTabs';
import { CHAT_REPORT_REASONS } from '../chats/safety';
import { useSavedIds, useToggleSaved } from '../explore/data';
import { absolute } from '../impact/data';
import { usePeople, type ListingKind } from './listing';

/** The picture (or pictures) at the top, with back, share and (signed in) the heart. */
export function Hero({ image, images, title, shareUrl, save }: { image: string | null; /** More of its own pictures, to swipe through. */ images?: string[]; title: string; shareUrl: string; save?: { type: SaveType; id: string } }) {
  const { t: tr } = useTranslation();
  const { status } = useSession();
  const saved = useSavedIds();
  const toggle = useToggleSaved();
  const isSaved = !!save && (saved.data ?? []).includes(`${save.type}:${save.id}`);
  const link = inviteLink(shareUrl);
  return (
    <DetailHero
      images={[...new Set([image, ...(images ?? [])])]}
      label={title}
      left={<HeroButton icon="chevron-left" label={tr('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} testID="page-back" />}
      right={
        <>
          {save && status === 'signedIn' ? <HeroButton icon="heart" on={isSaved} label={tr(isSaved ? 'happening.unsave' : 'happening.save')} onPress={() => toggle.mutate({ type: save.type, id: save.id })} testID="page-save" /> : null}
          <HeroButton icon="share-2" label={tr('xp.share')} onPress={() => void Share.share({ message: `${title}\n${link}`, url: link, title })} testID="page-share" />
        </>
      }
    />
  );
}

/** The page's sections as words with a line under the open one. */
export function PageTabs<K extends string>({ items, selected, onSelect, label }: { items: [K, string][]; selected: K; onSelect: (key: K) => void; label: string }) {
  const reduce = useReducedMotion();
  const at = Math.max(0, items.findIndex(([key]) => key === selected));
  const progress = useSharedValue(at);
  useEffect(() => {
    progress.value = reduce ? at : withTiming(at, { duration: 220 });
  }, [at, reduce, progress]);
  return <SectionTabs items={items} selected={selected} onSelect={onSelect} progress={progress} label={label} testID="page-tab" />;
}

/**
 * Who is coming: faces, then the number. The faces are the ones the server lets this member see
 * (hidden profiles, blocks, ages and the host's own choice are settled there); others see the number alone.
 */
export function GoingRow({ kind, subjectId, count, onPress }: { kind: ListingKind; subjectId: string; count?: number; onPress: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { status } = useSession();
  const people = usePeople(kind, subjectId, status === 'signedIn');
  const total = people.data?.count ?? count ?? 0;
  if (!total) return null;
  const items = people.data?.visible ? people.data.items : [];
  // The host first, then the others in the order they joined.
  const faces = [...items.filter((p) => p.isOrganizer), ...items.filter((p) => !p.isOrganizer)].filter((p) => !p.removed).map((p) => ({ id: p.id, name: p.name, uri: p.avatarUrl ? absolute(p.avatarUrl) : null }));
  const words = tr(`listing.people.${kind === 'EVENT' ? 'attendees' : 'participants'}`, { count: total });
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={words} testID="going-row" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 48 }}>
      {faces.length ? <AvatarStack testID="going-faces" people={faces} max={5} size={40} total={total} /> : <Icon name="users" size={22} />}
      <Text weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{words}</Text>
      <Icon name="chevron-right" size={18} color={t.colors.textFaint} />
    </PressableScale>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space[1] }}>
      <Text variant="heading" weight="bold" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

/** The website's Report button, for activities and events. */
export function ReportLink({ targetType, targetId, name }: { targetType: ReportTarget; targetId: string; name: string }) {
  const { t: tr } = useTranslation();
  const [open, setOpen] = useState(false);
  const reasons = useMemo(() => CHAT_REPORT_REASONS.map((key) => ({ key, label: tr(`report.reason.${key}`), sendAs: tr(`report.reason.${key}`, { lng: 'en' }) })), [tr]);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
        <Text tone="danger" style={{ textDecorationLine: 'underline' }}>{tr('happening.report')}</Text>
      </Pressable>
      <ReportSheet
        visible={open}
        title={tr('report.reportName', { name })}
        body={tr('happening.reportBody')}
        reasons={reasons}
        onSubmit={async (reason) => {
          await api.report(targetType, targetId, reason);
          Alert.alert(tr('report.thanksTitle'), tr('report.thanksBody'));
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
