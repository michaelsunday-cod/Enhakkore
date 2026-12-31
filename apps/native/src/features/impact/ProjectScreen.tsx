import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WEBSITE_URL } from '@/core/config/env';
import { openLink } from '@/core/links';
import { BackButton, Button, Card, DetailHero, DetailPanel, FactRow, FootBar, HeroButton, OfflineBanner, StatusShade, Text, useTheme, type IconName } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Badge } from '../experiences/ExperiencesScreen';
import { BlockTitle } from '../experiences/TabTopBar';
import { useSite } from '../travel/data';
import { absolute, fundingOf, openDonate, isWsc, longDate, monthYear, useProject } from './data';
import { Loader } from '@/ui/Loader';
import { PullRefresh } from '@/ui/PullRefresh';

/**
 * One Impact project, as on the website's project page: photographs, the
 * summary and story, the facts the team recorded, updates, verified donations
 * (only when switched on) and the partner. Give: see openDonate.
 */
export function ProjectScreen({ slug }: { slug: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const query = useProject(slug);
  const site = useSite();
  const pull = usePullRefresh(query.refetch);
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const webUrl = `${WEBSITE_URL}/impact/${encodeURIComponent(slug)}`;

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/impact'));

  const project = query.data;
  if (!project) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }}>
        <OfflineBanner />
        <View style={{ padding: t.space[4] }}><BackButton onPress={goBack} /></View>
        {query.isError ? (
          <Card style={{ margin: t.space[4] }}>
            <Text>{tr('impact.projectError')}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )}
      </SafeAreaView>
    );
  }

  const done = project.status === 'COMPLETED';
  const photos = [project.heroImage, ...project.gallery].map(absolute).filter((src, i, all): src is string => !!src && all.indexOf(src) === i);
  const funding = fundingOf(project);
  const wscLogo = absolute(site.data?.settings.brand?.wscLogoUrl);
  const share = () => void Share.share({ message: `${project.title}\n${webUrl}`, url: webUrl, title: project.title });
  const donate = () => openDonate(project.slug);
  const facts = ([
    ['users', tr('impact.fact.for'), project.beneficiaryGroup],
    ['map-pin', tr('impact.fact.where'), project.location],
    ['target', tr('impact.fact.reach'), project.beneficiaries ? tr('impact.reach', { count: project.beneficiaries }) : null],
    ['calendar', tr('impact.fact.completed'), project.completedAt ? monthYear(project.completedAt, locale) : null],
  ] as [IconName, string, string | null][]).filter((f): f is [IconName, string, string] => !!f[2]);
  const description = project.description.startsWith(project.summary) ? project.description.slice(project.summary.length).trim() : project.description;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }} testID="impact-page">
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ paddingBottom: 120 }}>
        <DetailHero
          images={photos}
          label={project.title}
          left={<HeroButton icon="chevron-left" label={tr('common.back')} onPress={goBack} testID="back-button" />}
          right={<HeroButton icon="share-2" label={tr('xp.share')} onPress={share} testID="project-share" />}
        />
        <DetailPanel>
          <OfflineBanner />
          <View style={{ gap: 4 }}>
            <Text variant="caption" tone="muted">{`${tr(`impact.category.${project.category}`, { defaultValue: tr('impact.category.COMMUNITY') })} · ${project.location}`}</Text>
            <Text variant="title" accessibilityRole="header">{project.title}</Text>
            <Badge label={done ? tr('impact.completedProject') : tr('impact.project')} style={{ marginTop: t.space[2] }} />
          </View>

          <Text weight="semibold">{project.summary}</Text>
          {description ? <Text>{description}</Text> : null}

          {facts.length ? (
            <View style={{ gap: t.space[2] }}>{facts.map(([icon, label, value]) => <FactRow key={label} icon={icon} title={value} sub={label} />)}</View>
          ) : null}

          {project.videoUrl ? <Button label={tr('impact.watchVideo')} icon="play" variant="secondary" onPress={() => void openLink(project.videoUrl!, router)} /> : null}

          {funding ? (
            <Card testID="project-funding">
              <Text tone="muted">{tr('impact.verified')}</Text>
              <Text variant="title">{funding.raised}</Text>
              {funding.goal && funding.percent !== null ? (
                <>
                  <View style={{ height: 8, borderRadius: 999, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised }}>
                    <View style={{ width: `${funding.percent}%`, height: '100%', borderRadius: 999, backgroundColor: t.colors.highlight }} />
                  </View>
                  <Text tone="muted">{tr('impact.ofGoal', { goal: funding.goal })}</Text>
                </>
              ) : null}
              <Text variant="caption" tone="muted">{tr('impact.verifiedNote')}</Text>
            </Card>
          ) : null}

          {project.partnerName ? (
            <Card>
              {isWsc(project.partnerName) && wscLogo ? (
                <View style={{ alignSelf: 'flex-start', borderRadius: 12, padding: 8, backgroundColor: 'white' }}>
                  <Image source={{ uri: wscLogo }} style={{ width: 120, height: 48 }} contentFit="contain" accessibilityLabel="WSC — We Save Children" />
                </View>
              ) : null}
              <Text weight="bold">{tr('impact.with', { name: project.partnerName })}</Text>
              {project.partnerNote ? <Text tone="muted">{project.partnerNote}</Text> : null}
            </Card>
          ) : null}

          {project.updates.length ? (
            <View style={{ gap: t.space[3] }}>
              <BlockTitle>{tr('impact.updates')}</BlockTitle>
              {project.updates.map((u) => (
                <Card key={u.id}>
                  <Text variant="caption" tone="muted">{longDate(u.publishedAt, locale)}</Text>
                  <Text weight="bold">{u.title}</Text>
                  <Text>{u.body}</Text>
                </Card>
              ))}
            </View>
          ) : null}

          {photos.length ? <Text variant="caption" tone="muted">{tr('impact.consent')}</Text> : null}
        </DetailPanel>
      </ScrollView>

      <FootBar testID="project-foot">
        <Button label={tr('impact.volunteer')} variant="secondary" grow onPress={() => router.push('/impact/volunteer')} testID="project-volunteer" />
        <Button label={tr('impact.donate')} grow onPress={donate} testID="project-donate" />
      </FootBar>
      <StatusShade />
    </View>
  );
}
