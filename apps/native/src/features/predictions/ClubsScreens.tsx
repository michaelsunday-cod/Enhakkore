import type { SportsFixture, SportsMatchPage, SportsLineupPlayer } from '@enhakkore/api-client';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Button, Card, Icon, SegmentedTabs, Text, useDarkSide, useTheme } from '@/ui';
import { Chips } from '../explore/Chips';
import { eventKind, failedParts, leagueEmptyKind, leagueTabs, matchState, rankIn, useLeague, useLeagues, useMatchDetail, useTeam, type EventKind, type LeagueTab } from './clubs';
import { Answer, Crest, DetailFrame, Empty, LinkRow, MatchList, Panel, SectionTitle, Tables, openLeague, openTeam, useLocale, type Followed } from './clubsParts';
import { Scoreboard } from './Scoreboard';

/** The followed leagues (slug → country), so a competition opens its page only when there is one. */
function useFollowed(): Followed {
  const leagues = useLeagues();
  return useMemo(() => new Map((leagues.data?.items ?? []).map((l) => [l.slug, l.countryName ?? null])), [leagues.data]);
}

/* ------------------------------- League ------------------------------- */

export function LeagueScreen({ slug }: { slug: string }) {
  const t = useTheme();
  const { tr } = useLocale();
  const [season, setSeason] = useState<string | null>(null);
  const q = useLeague(slug, season);
  const [picked, setPicked] = useState<LeagueTab | null>(null);
  const name = q.data && q.data.available ? q.data.league.name : tr('clubs.league');
  return (
    <DetailFrame title={name} onRefresh={q.refetch} testID="clubs-league-screen">
      <Answer q={q}>
        {(d) => {
          const tabs = leagueTabs(d);
          const tab = picked && tabs.includes(picked) ? picked : tabs[0] ?? null;
          const shown = d.season ?? d.league.seasonLabel ?? (d.league.season ? String(d.league.season) : null);
          const seasons = (d.seasons ?? []).slice(0, 10);
          const emptyKind = leagueEmptyKind(d);
          const failed = failedParts(d);
          return (
            <View style={{ gap: t.space[3] }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <Crest uri={d.league.logo} size={48} />
                <View style={{ flex: 1 }}>
                  <Text variant="heading" weight="bold">{d.league.name}</Text>
                  {shown ? <Text tone="muted" testID="clubs-league-season">{tr('clubs.season', { season: shown })}</Text> : null}
                </View>
              </View>
              {seasons.length > 1 ? (
                <Chips
                  items={seasons.map((x) => ({ key: x, label: x }))}
                  selected={shown ?? ''}
                  onSelect={(k) => { setSeason(k); setPicked(null); }}
                  label={tr('clubs.seasonLabel')}
                />
              ) : null}
              {d.showingPrevious && d.currentSeason && shown ? <Empty text={tr('clubs.showingPrevious', { current: d.currentSeason, season: shown })} /> : null}
              {emptyKind === 'unavailable' ? (
                <Card>
                  <Text>{tr('clubs.leagueUnavailable')}</Text>
                  <Button label={tr('common.retry')} variant="secondary" onPress={() => void q.refetch()} />
                </Card>
              ) : null}
              {emptyKind === 'notCovered' ? <Empty text={tr('clubs.notCovered')} /> : null}
              {emptyKind === 'nothing' ? <Empty text={[shown ? tr('clubs.nothingForSeason', { season: shown }) : tr('clubs.nothingNoSeason'), seasons.length > 1 ? tr('clubs.tryEarlierSeason') : ''].filter(Boolean).join(' ')} /> : null}
              {tab ? (
                <>
                  {tabs.length > 1 ? (
                    <SegmentedTabs variant="underline" items={tabs.map((k) => ({ key: k, label: tr(`clubs.leagueTab.${k}`) }))} selected={tab} onSelect={setPicked} label={d.league.name} />
                  ) : (
                    <SectionTitle>{tr(`clubs.leagueTab.${tab}`)}</SectionTitle>
                  )}
                  {failed.length ? (
                    <Card>
                      <Text tone="muted">{tr('clubs.someUnavailable', { parts: failed.map((k) => tr(`clubs.leagueTab.${k}`)).join(', ') })}</Text>
                      <Button label={tr('common.retry')} variant="secondary" onPress={() => void q.refetch()} />
                    </Card>
                  ) : null}
                  {tab === 'table' ? <Tables groups={d.standings} empty={tr('clubs.noTable')} /> : null}
                  {tab === 'fixtures' ? <MatchList items={d.upcoming} empty={tr('clubs.noUpcoming')} grouped={false} showDate /> : null}
                  {tab === 'results' ? <MatchList items={d.results} empty={tr('clubs.noResultsYet')} grouped={false} showDate /> : null}
                  {tab === 'teams' ? (
                    <View style={{ gap: t.space[2] }}>
                      {d.teamsSource === 'table' || d.teamsSource === 'fixtures' ? (
                        <Text variant="caption" tone="muted">{tr(d.teamsSource === 'table' ? 'clubs.teamsFromTable' : 'clubs.teamsFromFixtures')}</Text>
                      ) : null}
                      <Panel>
                        {d.teams.map((x, i) => <LinkRow key={String(x.id)} first={i === 0} logo={x.logo} title={x.name} subtitle={x.country ?? null} onPress={() => openTeam(x.id)} testID="clubs-team" />)}
                      </Panel>
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          );
        }}
      </Answer>
    </DetailFrame>
  );
}

/* -------------------------------- Team -------------------------------- */

type TeamTab = 'fixtures' | 'results' | 'squad';

export function TeamScreen({ id }: { id: string }) {
  const t = useTheme();
  const { tr } = useLocale();
  const q = useTeam(id);
  const followed = useFollowed();
  const [tab, setTab] = useState<TeamTab>('fixtures');
  const soft = useDarkSide().colors.textMuted;
  const name = q.data && q.data.available ? q.data.team.name : tr('clubs.team');
  return (
    <DetailFrame title={name} onRefresh={q.refetch} testID="clubs-team-screen">
      <Answer q={q}>
        {(d) => (
          <View style={{ gap: t.space[3] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4], padding: t.space[4], borderRadius: 20, borderWidth: 1, borderColor: t.name === 'dark' ? t.colors.border : t.colors.header, backgroundColor: t.colors.header }}>
              {d.team.logo ? <Crest uri={d.team.logo} size={60} /> : null}
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="title" style={{ color: t.colors.onHeader }}>{d.team.name}</Text>
                {d.team.country ? <Text style={{ color: soft }}>{d.team.country}</Text> : null}
                {d.team.founded ? <Text variant="caption" style={{ color: soft }}>{tr('clubs.founded', { year: String(d.team.founded) })}</Text> : null}
                {d.team.venue ? <Text variant="caption" numberOfLines={2} style={{ color: soft }}>{d.team.venue}</Text> : null}
              </View>
            </View>
            {d.competitions.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {d.competitions.map((c) => {
                  const opens = !!c.slug && followed.has(c.slug);
                  return (
                    <Pressable
                      key={String(c.id)}
                      disabled={!opens}
                      onPress={() => c.slug && openLeague(c.slug)}
                      accessibilityRole={opens ? 'link' : undefined}
                      hitSlop={4}
                      style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: t.space[3], borderRadius: t.radius.pill, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}
                    >
                      <Text variant="caption" weight="semibold">{c.name}</Text>
                      {opens ? <Icon name="chevron-right" size={14} color={t.colors.textMuted} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            <SegmentedTabs variant="underline" items={(['fixtures', 'results', 'squad'] as TeamTab[]).map((k) => ({ key: k, label: tr(`clubs.teamTab.${k}`) }))} selected={tab} onSelect={setTab} label={d.team.name} />
            {tab === 'fixtures' ? <MatchList items={d.upcoming} empty={tr('clubs.noUpcoming')} followed={followed} showDate /> : null}
            {tab === 'results' ? <MatchList items={d.results} empty={tr('clubs.noResultsYet')} followed={followed} showDate /> : null}
            {tab === 'squad' ? <Squad squad={d.squad} /> : null}
          </View>
        )}
      </Answer>
    </DetailFrame>
  );
}

function Squad({ squad }: { squad: { id: number | string; name: string; age: number | null; number: number | null; position: string; photo: string | null }[] }) {
  const t = useTheme();
  const { tr } = useLocale();
  const groups = useMemo(() => {
    const m = new Map<string, typeof squad>();
    for (const p of squad) m.set(p.position || tr('clubs.otherPlayers'), [...(m.get(p.position || tr('clubs.otherPlayers')) ?? []), p]);
    return [...m.entries()];
  }, [squad, tr]);
  if (!squad.length) return <Empty text={tr('clubs.noSquad')} />;
  return (
    <View style={{ gap: t.space[3] }}>
      {groups.map(([pos, players]) => (
        <Panel key={pos} title={pos}>
          {players.map((p, i) => (
            <View key={String(p.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[3], paddingVertical: 8, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.colors.border }}>
              <Text variant="caption" tone="muted" style={{ width: 24, textAlign: 'center' }}>{p.number ?? ''}</Text>
              <Crest uri={p.photo} size={28} />
              <Text style={{ flex: 1 }} numberOfLines={1}>{p.name}</Text>
              {p.age ? <Text variant="caption" tone="muted">{tr('clubs.age', { age: String(p.age) })}</Text> : null}
            </View>
          ))}
        </Panel>
      ))}
    </View>
  );
}

/* -------------------------------- Match -------------------------------- */

type MatchTab = 'summary' | 'lineups' | 'stats' | 'h2h' | 'form' | 'table';

export function ClubMatchScreen({ id }: { id: string }) {
  const t = useTheme();
  const { tr } = useLocale();
  const q = useMatchDetail(id);
  const followed = useFollowed();
  const [tab, setTab] = useState<MatchTab>('summary');
  const d = q.data && q.data.available ? q.data : null;
  const slug = d?.fixture.league.slug;
  // Line-ups and numbers are always looked for, so their tabs stay and say when there is nothing yet; the rest shows only with data.
  const tabs: MatchTab[] = d
    ? (['summary', 'lineups', 'stats', 'h2h', 'form', 'table'] as MatchTab[]).filter(
        (k) => k === 'summary' || k === 'lineups' || k === 'stats' || (k === 'h2h' && d.h2h.length) || (k === 'form' && (d.form.home.length || d.form.away.length)) || (k === 'table' && d.table.length),
      )
    : ['summary'];
  const shown = tabs.includes(tab) ? tab : 'summary';
  return (
    <DetailFrame title={d?.fixture.league.name ?? tr('clubs.match')} onTitlePress={slug && followed.has(slug) ? () => openLeague(slug) : undefined} onRefresh={q.refetch} testID="clubs-match-screen">
      <Answer q={q}>
        {(m) => (
          <View style={{ gap: t.space[4] }}>
            <MatchScore m={m} />
            <SegmentedTabs variant="underline" scrollable items={tabs.map((k) => ({ key: k, label: tr(`clubs.matchTab.${k}`) }))} selected={shown} onSelect={setTab} label={`${m.fixture.home.name} – ${m.fixture.away.name}`} testID="match-tab" />
            {shown === 'summary' ? <Summary m={m} /> : null}
            {shown === 'lineups' ? <Lineups m={m} /> : null}
            {shown === 'stats' ? <Stats m={m} /> : null}
            {shown === 'h2h' ? <MatchList items={m.h2h} empty={tr('clubs.noH2h')} grouped={false} showDate /> : null}
            {shown === 'form' ? (
              <View style={{ gap: t.space[3] }}>
                <SectionTitle>{m.fixture.home.name}</SectionTitle>
                <MatchList items={m.form.home} empty={tr('clubs.noResultsYet')} grouped={false} showDate />
                <SectionTitle>{m.fixture.away.name}</SectionTitle>
                <MatchList items={m.form.away} empty={tr('clubs.noResultsYet')} grouped={false} showDate />
              </View>
            ) : null}
            {shown === 'table' ? <Tables groups={m.table} empty={tr('clubs.noTable')} highlight={new Set([String(m.fixture.home.id), String(m.fixture.away.id)])} /> : null}
          </View>
        )}
      </Answer>
    </DetailFrame>
  );
}

function MatchScore({ m }: { m: SportsMatchPage }) {
  const { tr, locale } = useLocale();
  const f = m.fixture;
  const state = matchState(f, locale);
  const scored = f.score.home != null && f.score.away != null;
  const when = new Date(f.date).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const top = state.kind === 'time' ? when : state.text === 'FT' ? tr('predictions.fullTime') : state.text;
  const team = (x: SportsFixture['home']) => {
    const rank = rankIn(m.table, x.id);
    return { name: x.name, logo: x.logo, note: rank ? tr('football.place', { place: rank }) : null, onPress: () => openTeam(x.id) };
  };
  return (
    <Scoreboard
      live={f.live}
      top={top}
      home={team(f.home)}
      away={team(f.away)}
      score={scored ? `${f.score.home} – ${f.score.away}` : null}
      foot={[f.league.round, state.kind === 'time' ? null : when, f.venue, f.live ? tr('clubs.updatesLive') : null]}
      label={`${f.home.name} ${f.score.home ?? ''} – ${f.score.away ?? ''} ${f.away.name}, ${state.text}`}
    />
  );
}

/** The referee's yellow card is yellow in both themes. */
const BOOKED = '#F2C230';

/** What happened: a ball, a card in its own colour, two arrows for a change. */
function EventMark({ kind }: { kind: EventKind }) {
  const t = useTheme();
  if (kind === 'yellow' || kind === 'red') return <View style={{ width: 13, height: 18, borderRadius: 3, backgroundColor: kind === 'red' ? t.colors.danger : BOOKED }} />;
  if (kind === 'goal')
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={t.colors.text} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round">
        <Circle cx={12} cy={12} r={9.5} />
        <Path d="M12 7.8l4 2.9-1.5 4.7h-5L8 10.7zM12 7.8V2.7M16 10.7l4.8-1.6M14.5 15.4l3 4.2M9.5 15.4l-3 4.2M8 10.7L3.2 9.1" />
      </Svg>
    );
  return kind === 'other' ? null : <Icon name={kind === 'sub' ? 'refresh-cw' : 'video'} size={18} />;
}

function Summary({ m }: { m: SportsMatchPage }) {
  const t = useTheme();
  const { tr } = useLocale();
  const events = [...m.events].sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
  const info = [
    m.info.city,
    m.info.referee ? `${tr('clubs.referee')}: ${m.info.referee}` : null,
    m.info.spectators ? `${tr('clubs.spectators')}: ${m.info.spectators.toLocaleString()}` : null,
    m.info.season ? tr('clubs.season', { season: m.info.season }) : null,
  ].filter(Boolean) as string[];
  return (
    <View style={{ gap: t.space[4] }}>
      {events.length ? (
        <View accessibilityLabel={tr('clubs.events')}>
          {events.map((e, i) => {
            const who = [e.player, e.assist ? `(${e.assist})` : null].filter(Boolean).join(' ');
            const minute = e.minute != null ? `${e.minute}${e.extra ? `+${e.extra}` : ''}′` : '';
            const sub = [who ? e.detail || e.type : null, e.team].filter(Boolean).join(', ');
            return (
              <View key={i} testID="clubs-event" accessible accessibilityLabel={[minute, who || e.detail, sub].filter(Boolean).join(', ')} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 56, paddingVertical: 8, borderBottomWidth: i === events.length - 1 ? 0 : 1, borderBottomColor: t.colors.border }}>
                <Text weight="bold" tabular style={{ width: 46 }}>{minute}</Text>
                <View style={{ width: 24, alignItems: 'center' }}><EventMark kind={eventKind(e.type, e.detail)} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text weight="semibold">{who || e.detail || e.type}</Text>
                  {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <Empty text={m.fixture.live || m.fixture.finished ? tr('clubs.noEvents') : tr('clubs.notStarted')} />
      )}
      {info.length ? (
        <Panel title={tr('clubs.matchInfo')}>
          <View style={{ padding: t.space[4], gap: 6 }}>
            {info.map((x) => <Text key={x}>{x}</Text>)}
          </View>
        </Panel>
      ) : null}
    </View>
  );
}

function Lineups({ m }: { m: SportsMatchPage }) {
  const t = useTheme();
  const { tr } = useLocale();
  const player = (p: SportsLineupPlayer, i: number) => (
    <View key={`${p.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingHorizontal: t.space[3], paddingVertical: 6, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.colors.border }}>
      <Text variant="caption" tone="muted" style={{ width: 24, textAlign: 'center' }}>{p.number ?? ''}</Text>
      <Text style={{ flex: 1 }} numberOfLines={1}>{p.name}</Text>
      {p.pos ? <Text variant="caption" tone="muted">{p.pos}</Text> : null}
    </View>
  );
  if (!m.lineups.length) return <Empty text={tr('football.lineupsSoon')} />;
  return (
    <View style={{ gap: t.space[3] }}>
      {m.lineups.map((l) => (
        <View key={String(l.teamId)} style={{ gap: 6 }}>
          <Panel title={[l.team, l.formation].filter(Boolean).join(' · ')} logo={l.logo}>
            {l.startXI.map(player)}
          </Panel>
          {l.substitutes.length ? <Panel title={tr('clubs.substitutes')}>{l.substitutes.map(player)}</Panel> : null}
          {l.coach ? <Text variant="caption" tone="muted">{tr('clubs.coach')}: {l.coach}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function Stats({ m }: { m: SportsMatchPage }) {
  const t = useTheme();
  const { tr } = useLocale();
  const [home, away] = m.statistics;
  if (!home?.items.length) return <Empty text={tr('football.numbersSoon')} />;
  // Each side's bar grows from the middle; the side with more is darker.
  const bar = (share: number, more: boolean, end: boolean) => (
    <View style={{ flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: t.colors.surfaceRaised, alignItems: end ? 'flex-end' : 'flex-start' }}>
      <View style={{ width: `${Math.round(share * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: more ? t.colors.text : t.colors.borderStrong }} />
    </View>
  );
  return (
    <Panel>
      <View style={{ padding: t.space[4], gap: t.space[4] }}>
        <View style={{ flexDirection: 'row', gap: t.space[3] }}>
          <Text weight="bold" numberOfLines={2} style={{ flex: 1 }}>{home.team}</Text>
          <Text weight="bold" numberOfLines={2} style={{ flex: 1, textAlign: 'right' }}>{away?.team ?? ''}</Text>
        </View>
        {home.items.map((s) => {
          const other = away?.items.find((x) => x.type === s.type)?.value ?? null;
          const a = parseFloat(String(s.value ?? 0)) || 0;
          const b = parseFloat(String(other ?? 0)) || 0;
          const all = a + b;
          return (
            <View key={s.type} testID="clubs-stat" style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text weight="bold" tabular style={{ width: 56 }}>{s.value ?? '–'}</Text>
                <Text variant="caption" tone="muted" center style={{ flex: 1 }}>{s.type}</Text>
                <Text weight="bold" tabular style={{ width: 56, textAlign: 'right' }}>{other ?? '–'}</Text>
              </View>
              <View aria-hidden style={{ flexDirection: 'row', gap: 6 }}>
                {bar(all ? a / all : 0, a >= b, true)}
                {bar(all ? b / all : 0, b >= a, false)}
              </View>
            </View>
          );
        })}
      </View>
    </Panel>
  );
}
