import type { ImpactProject } from '@enhakkore/api-client';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { openLink } from '@/core/links';
import { Button, Card, HeaderPanel, Icon, ImageWithFallback, OfflineBanner, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { useDockSpace } from '@/ui/dock';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { BlockTitle, TabTopBar } from '../experiences/TabTopBar';
import { tripWhatsApp, useSite } from '../travel/data';
import { absolute, openDonate, splitProjects, useProjects } from './data';

const WSC_INSTAGRAM = 'https://www.instagram.com/_wsc2022';

/**
 * Impact, as on the website: the Enhakkore Impact projects, current and completed, with
 * real photographs only, and WSC — We Save Children. The first project is the large story
 * on top. Give shows the donation details in the app on Android and opens the website on
 * iPhone (see openDonate); Help is the volunteer form in the app.
 */
export function ImpactScreen() {
  const dock = useDockSpace();
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [search, setSearch] = useState('');
  const projects = useProjects();
  const site = useSite();
  const pull = usePullRefresh(projects.refetch);
  const wa = tripWhatsApp(site.data, null, 'general');
  const settings = site.data?.settings;
  const intro = settings?.impact?.wscIntro;
  const logo = absolute(settings?.brand?.wscLogoUrl) ?? `${WEBSITE_URL}/brand/refined/wsc-logo.png`;
  const all = projects.data ?? [];
  const { current, completed } = splitProjects(all);
  const story = current[0] ?? completed[0];
  const more = current.filter((p) => p !== story);
  const done = completed.filter((p) => p !== story);

  const donate = () => openDonate();
  const volunteer = () => router.push('/impact/volunteer');

  const section = (title: string, children: ReactNode) => (
    <View style={{ gap: t.space[3] }}>
      <BlockTitle>{title}</BlockTitle>
      {children}
    </View>
  );
  const rows = (list: ImpactProject[]) => list.map((p) => <ProjectRow key={p.slug} project={p} />);
  const give = (
    <View style={{ flexDirection: 'row', gap: t.space[3] }}>
      <Button label={tr('impact.donate')} size="lg" grow onPress={donate} testID="impact-donate" />
      <Button label={tr('impact.getInvolved')} size="lg" variant="secondary" grow onPress={volunteer} testID="impact-help" />
    </View>
  );

  const words = search.trim().toLowerCase();
  const found = words ? all.filter((p) => [p.title, p.location, p.summary, p.partnerName].some((s) => s?.toLowerCase().includes(words))) : [];

  let top: ReactNode;
  if (projects.isPending) top = <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />;
  else if (projects.isError && !projects.data)
    top = (
      <Card>
        <Text>{tr('impact.error')}</Text>
        <Button label={tr('common.retry')} variant="secondary" onPress={() => void projects.refetch()} />
      </Card>
    );
  else if (story) top = <Story project={story} />;
  else
    top = (
      <Card>
        <Text weight="semibold">{tr('impact.emptyTitle')}</Text>
        <Text tone="muted">{tr('impact.emptyBody')}</Text>
      </Card>
    );

  const ways: [IconName, string, string, () => void, string][] = [
    ['hand-heart', tr('impact.donate'), tr('impact.donateBody'), donate, 'impact-way-give'],
    ['users', tr('impact.volunteer'), tr('impact.volunteerBody'), volunteer, 'impact-way-volunteer'],
    ...(wa ? ([['message-circle', tr('impact.partner'), tr('impact.partnerBody'), () => void openLink(wa, router), 'impact-way-partner']] as [IconName, string, string, () => void, string][]) : []),
  ];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      <TabTopBar testID="impact-top-bar" title={tr('tabs.impact')} search={{ value: search, onChange: setSearch, onClear: () => setSearch(''), placeholder: tr('explore.searchShort'), label: tr('impact.search'), testID: 'impact-search' }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], gap: t.space[5], paddingBottom: t.space[8] + dock }} refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} testID="impact-list">
        {words && projects.data ? (
          found.length ? <View style={{ gap: t.space[3] }}>{rows(found)}</View> : (
            <Card testID="impact-no-match">
              <Text weight="semibold">{tr('impact.noMatch')}</Text>
              <Button label={tr('explore.clearSearch')} variant="secondary" onPress={() => setSearch('')} />
            </Card>
          )
        ) : (
          <>
            <View style={{ gap: t.space[3] }}>
              {top}
              {give}
            </View>
            {more.length ? section(tr('impact.more'), rows(more)) : null}
            {done.length ? section(tr('impact.done'), rows(done)) : null}

            {/* WSC */}
            <HeaderPanel style={{ borderRadius: 16, padding: t.space[5], gap: t.space[3] }}>
              <View style={{ alignSelf: 'flex-start', borderRadius: 12, padding: 8, backgroundColor: 'white' }}>
                <Image source={{ uri: logo }} style={{ width: 120, height: 48 }} contentFit="contain" accessibilityLabel="WSC — We Save Children" />
              </View>
              <Text variant="caption" weight="bold" style={{ color: t.colors.headerAccent }}>{tr('impact.subtitle')}</Text>
              <Text variant="heading" weight="bold" style={{ color: t.colors.onImage }}>{tr('impact.headline')}</Text>
              {intro ? <Text style={{ color: t.colors.onImage, opacity: 0.82 }}>{intro}</Text> : null}
              <Text variant="caption" style={{ color: t.colors.onImage, opacity: 0.7 }}>{tr('impact.honest')}</Text>
              <Pressable onPress={() => void openLink(WSC_INSTAGRAM, router)} accessibilityRole="link" testID="impact-instagram" style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text weight="semibold" style={{ color: t.colors.headerAccent }}>{tr('impact.instagram')}</Text>
              </Pressable>
            </HeaderPanel>

            {section(
              tr('impact.ways'),
              <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
                {ways.map(([icon, title, text, onPress, testID], i) => (
                  <Pressable key={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${text}`} testID={testID} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space[3], padding: t.space[4], borderTopWidth: i ? 1 : 0, borderTopColor: t.colors.border, opacity: pressed ? 0.6 : 1 })}>
                    <Icon name={icon} size={22} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text weight="bold">{title}</Text>
                      <Text variant="caption" tone="muted">{text}</Text>
                    </View>
                    <Icon name="chevron-right" size={18} color={t.colors.textMuted} />
                  </Pressable>
                ))}
              </View>,
            )}
            <Text variant="caption" tone="muted" center>{tr('impact.notEveryTrip')}</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const open = (project: ImpactProject) => router.push(`/impact/${encodeURIComponent(project.slug)}`);

/** The first project: a tall photograph with its place, title and summary on it. */
function Story({ project }: { project: ImpactProject }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const wide = width - t.space[4] * 2;
  return (
    <PressableScale onPress={() => open(project)} accessibilityRole="link" accessibilityLabel={[project.title, project.location, project.summary].join('. ')} testID="impact-story" scaleTo={t.motion.scale.card}>
      <ImageWithFallback uri={absolute(project.heroImage)} width={wide} radius={20} fallback="gradient" scrim="bottom" priority="high" recyclingKey={project.slug} contentStyle={{ justifyContent: 'flex-end', padding: t.space[4], gap: 4 }} style={{ height: Math.min(520, Math.round(wide * 1.2)) }}>
        <Text variant="caption" weight="semibold" style={{ color: t.colors.onImage }}>{[project.status === 'COMPLETED' ? tr('impact.completed') : tr('impact.kicker'), project.location].filter(Boolean).join(', ')}</Text>
        <Text variant="title" style={{ color: t.colors.onImage }}>{project.title}</Text>
        <Text numberOfLines={3} style={{ color: t.colors.onImage }}>{project.summary}</Text>
      </ImageWithFallback>
    </PressableScale>
  );
}

/** Another project: its photograph on the left, its kind and place, title and summary. */
function ProjectRow({ project }: { project: ImpactProject }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const kind = project.status === 'COMPLETED' ? tr('impact.completed') : tr(`impact.category.${project.category}`, { defaultValue: tr('impact.category.COMMUNITY') });
  return (
    <PressableScale onPress={() => open(project)} accessibilityRole="link" accessibilityLabel={[project.title, kind, project.location].join('. ')} testID="impact-card" scaleTo={t.motion.scale.card} style={{ flexDirection: 'row', minHeight: 116, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
      <ImageWithFallback uri={absolute(project.heroImage)} width={104} radius={0} fallback="gradient" recyclingKey={project.slug} style={{ alignSelf: 'stretch' }} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'center', padding: t.space[3], gap: 2 }}>
        <Text variant="caption" tone="muted" numberOfLines={1}>{[kind, project.location].filter(Boolean).join(', ')}</Text>
        <Text weight="bold" numberOfLines={2}>{project.title}</Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>{project.summary}</Text>
      </View>
    </PressableScale>
  );
}
