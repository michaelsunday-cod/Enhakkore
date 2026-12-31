import type { SportsLeague } from '@enhakkore/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Button, Card, SectionHeader, Text, useTheme } from '@/ui';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Chips } from '../explore/Chips';
import { daysFor, leagueLine, localDay, matchLeagues, useFixtures, useLeague, useLeagues, useLive, useStandings, useTeamSearch, type ClubsTab } from './clubs';
import { errorMessage } from '@/core/errors';
import { Answer, Empty, LinkRow, MatchList, Panel, Spinner, Tables, openLeague, openTeam, useLocale, type Followed } from './clubsParts';
import { PullRefresh } from '@/ui/PullRefresh';

/**
 * One tab of Football: live scores, fixtures, results, tables, teams or
 * leagues, or what a search found. Matches open the full match page, teams
 * their team page, leagues their league page. Real data from the sports
 * service only.
 */
export function ClubsView({ tab, q, onTab }: { tab: ClubsTab; /** What is typed in the search box. */ q: string; onTab: (tab: ClubsTab) => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const leagues = useLeagues();
  const leagueList = leagues.data?.items ?? [];
  const followed: Followed = useMemo(() => new Map(leagueList.map((l) => [l.slug, l.countryName ?? null])), [leagueList]);
  const searching = q.trim().length >= 2;

  const client = useQueryClient();
  // Pull to refresh reloads whatever the open tab shows.
  const pull = usePullRefresh(() => client.refetchQueries({ queryKey: ['sports'], type: 'active' }));

  return (
    <ScrollView
      contentContainerStyle={{ padding: t.space[4], paddingBottom: t.space[8], gap: t.space[3] }}
      refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />}
      keyboardShouldPersistTaps="handled"
      testID="clubs-view"
    >
      {searching ? (
        <SearchResults q={q} leagues={leagueList} />
      ) : leagues.isError && !leagues.data && ['tables', 'teams', 'leagues'].includes(tab) ? (
        // Nothing arrived, which is not the same as no leagues.
        <Card testID="clubs-leagues-error">
          <Text>{errorMessage(leagues.error)}</Text>
          <Button label={tr('common.retry')} variant="secondary" onPress={() => void leagues.refetch()} testID="clubs-leagues-retry" />
        </Card>
      ) : (
        <>
          {tab === 'live' ? <LiveTab followed={followed} onFixtures={() => onTab('fixtures')} /> : null}
          {tab === 'fixtures' || tab === 'results' ? <DaysTab key={tab} tab={tab} leagues={leagueList} followed={followed} /> : null}
          {tab === 'tables' ? <TablesTab leagues={leagueList} loadingLeagues={leagues.isPending} /> : null}
          {tab === 'teams' ? <TeamsTab leagues={leagueList} loadingLeagues={leagues.isPending} /> : null}
          {tab === 'leagues' ? <LeaguesTab leagues={leagueList} loadingLeagues={leagues.isPending} /> : null}
        </>
      )}
    </ScrollView>
  );
}

function SearchResults({ q, leagues }: { q: string; leagues: SportsLeague[] }) {
  const t = useTheme();
  const { tr } = useLocale();
  const found = matchLeagues(leagues, q);
  const teams = useTeamSearch(q);
  const long = q.trim().length >= 3;
  return (
    <View style={{ gap: t.space[3] }}>
      {found.length ? (
        <Panel title={tr('clubs.tab.leagues')}>
          {found.map((l, i) => <LinkRow key={l.slug} first={i === 0} logo={l.logo} title={l.name} subtitle={leagueSubtitle(l, tr)} onPress={() => openLeague(l.slug)} testID="clubs-league" />)}
        </Panel>
      ) : null}
      {!long ? (
        found.length ? null : <Empty text={tr('clubs.searchMore')} />
      ) : (
        <Answer q={teams}>
          {(d) =>
            d.teams.length ? (
              <Panel title={tr('clubs.tab.teams')}>
                {d.teams.map((x, i) => <LinkRow key={String(x.id)} first={i === 0} logo={x.logo} title={x.name} subtitle={x.country} onPress={() => openTeam(x.id)} testID="clubs-team" />)}
              </Panel>
            ) : found.length ? <View /> : <Empty text={tr('clubs.noResults')} />
          }
        </Answer>
      )}
    </View>
  );
}

function LiveTab({ followed, onFixtures }: { followed: Followed; onFixtures: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const q = useLive();
  // What is still to come today, once it is known: a quiet hour is then not an empty page.
  const today = useFixtures(localDay(new Date()), '', true);
  const later = today.data?.available ? today.data.items.filter((f) => !f.live && !f.finished) : [];
  return (
    <View style={{ gap: t.space[5] }}>
      <Answer q={q}>
        {(d) => (
          <View style={{ gap: t.space[2] }}>
            <MatchList items={d.items} empty={tr('clubs.noLive')} followed={followed} />
            {d.items.length ? <Text variant="caption" tone="muted">{tr('clubs.updatesEveryMinute')}</Text> : null}
          </View>
        )}
      </Answer>
      {later.length ? (
        <View style={{ gap: t.space[1] }} testID="football-later">
          <SectionHeader title={tr('football.laterToday')} action={{ label: tr('football.allFixtures'), onPress: onFixtures }} />
          <MatchList items={later} empty="" followed={followed} />
        </View>
      ) : null}
    </View>
  );
}

function DaysTab({ tab, leagues, followed }: { tab: 'fixtures' | 'results'; leagues: SportsLeague[]; followed: Followed }) {
  const t = useTheme();
  const { tr, locale } = useLocale();
  const days = useMemo(() => daysFor(tab), [tab]);
  const today = days[0]!.value;
  const [date, setDate] = useState(today);
  const [league, setLeague] = useState('');
  const isToday = date === today;
  const q = useFixtures(date, league, isToday);
  const dayLabel = (offset: number, d: Date) =>
    offset === 0 ? tr('clubs.today') : offset === -1 ? tr('clubs.yesterday') : offset === 1 ? tr('clubs.tomorrow') : d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' });
  return (
    <View style={{ gap: t.space[3] }}>
      <Chips items={days.map((d) => ({ key: d.value, label: dayLabel(d.offset, d.date) }))} selected={date} onSelect={setDate} label={tr('clubs.day')} />
      {leagues.length ? (
        <Chips items={[{ key: '', label: tr('clubs.allCompetitions') }, ...leagues.map((l) => ({ key: l.slug, label: l.shortName ?? l.name }))]} selected={league} onSelect={setLeague} label={tr('clubs.competition')} />
      ) : null}
      <Answer q={q}>
        {(d) => {
          // Today's results are the matches that have ended; an earlier day shows all it had (a postponed match too).
          const items = tab === 'results' && isToday ? d.items.filter((f) => f.finished) : d.items;
          const none = tab === 'results' && isToday ? tr('football.noneEnded') : league ? tr('clubs.noMatchesLeague') : tr('clubs.noMatches');
          return <MatchList items={items} empty={none} followed={followed} />;
        }}
      </Answer>
    </View>
  );
}

/** League chips, the first followed league picked to start with. */
function useLeaguePick(leagues: SportsLeague[]) {
  const [picked, setPicked] = useState('');
  return [picked || leagues[0]?.slug || '', setPicked] as const;
}

function LeagueChips({ leagues, slug, onSelect }: { leagues: SportsLeague[]; slug: string; onSelect: (s: string) => void }) {
  const { t: tr } = useTranslation();
  return <Chips items={leagues.map((l) => ({ key: l.slug, label: l.shortName ?? l.name }))} selected={slug} onSelect={onSelect} label={tr('clubs.league')} />;
}

function NoLeagues({ loading }: { loading: boolean }) {
  const { t: tr } = useTranslation();
  return loading ? <Spinner /> : <Empty text={tr('clubs.noLeagues')} />;
}

function TablesTab({ leagues, loadingLeagues }: { leagues: SportsLeague[]; loadingLeagues: boolean }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [slug, setSlug] = useLeaguePick(leagues);
  const q = useStandings(slug);
  if (!leagues.length) return <NoLeagues loading={loadingLeagues} />;
  return (
    <View style={{ gap: t.space[3] }}>
      <LeagueChips leagues={leagues} slug={slug} onSelect={setSlug} />
      <Answer q={q}>{(d) => <Tables groups={d.groups} empty={tr('clubs.noTable')} />}</Answer>
    </View>
  );
}

function TeamsTab({ leagues, loadingLeagues }: { leagues: SportsLeague[]; loadingLeagues: boolean }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [slug, setSlug] = useLeaguePick(leagues);
  const q = useLeague(slug);
  if (!leagues.length) return <NoLeagues loading={loadingLeagues} />;
  return (
    <View style={{ gap: t.space[3] }}>
      <LeagueChips leagues={leagues} slug={slug} onSelect={setSlug} />
      <Answer q={q}>
        {(d) =>
          d.teams.length ? (
            <Panel>
              {d.teams.map((x, i) => <LinkRow key={String(x.id)} first={i === 0} logo={x.logo} title={x.name} onPress={() => openTeam(x.id)} testID="clubs-team" />)}
            </Panel>
          ) : (
            <Empty text={tr('clubs.noTeams')} />
          )
        }
      </Answer>
    </View>
  );
}

function LeaguesTab({ leagues, loadingLeagues }: { leagues: SportsLeague[]; loadingLeagues: boolean }) {
  const { tr } = useLocale();
  if (!leagues.length) return <NoLeagues loading={loadingLeagues} />;
  return (
    <Panel>
      {leagues.map((l, i) => <LinkRow key={l.slug} first={i === 0} logo={l.logo} title={l.name} subtitle={leagueSubtitle(l, tr)} onPress={() => openLeague(l.slug)} testID="clubs-league" />)}
    </Panel>
  );
}

/** Country (or continental/international) and season; "No data yet" only when the server's check found nothing. */
function leagueSubtitle(l: SportsLeague, tr: (k: string) => string) {
  const line = leagueLine(l, (level) => (level === 'CONTINENTAL' || level === 'INTERNATIONAL' ? tr(`clubs.level.${level}`) : null));
  return [line, l.coverage === 'none' ? tr('clubs.noData') : null].filter(Boolean).join(' · ') || null;
}
