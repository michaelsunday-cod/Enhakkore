import Ionicons from '@expo/vector-icons/Ionicons';
import type { GamingSessionCard } from '@enhakkore/api-client';
import type { ComponentProps, ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Button, Card, HRail, Icon, OfflineBanner, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { usePullRefresh } from '@/ui/usePullRefresh';
import { Badge } from '../experiences/ExperiencesScreen';
import { Chips } from '../explore/Chips';
import { absolute } from '../impact/data';
import { genresOf, go, isLocked, openCommunities, popularGames, shortWhen, useGame, useGamingCommunities, useGamingHub, type CommunityFilters } from './data';
import { drawingsFor } from './GameArt';
import { filterGames, paths, unlockPercent, type GameSort } from './logic';
import { ChipRow, FilterChip, GamingPage, Header, Loading, PickSheet, SearchBox } from './ui';
import { CommunityRow, Empty, GameTile, GuildRow, LeaderRow, MatchRow, Section, SessionRow, TournamentRow } from './parts';
import { PullRefresh } from '@/ui/PullRefresh';

/** One of the three big tiles: Communities, Tournaments, Leaderboard (the last two locked until the threshold). */
export function Tile({ icon, title, note, onPress, locked, testID }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; note: string; onPress?: () => void; locked?: boolean; testID: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={locked ? undefined : onPress} disabled={locked} accessibilityRole="button" accessibilityState={{ disabled: !!locked }} accessibilityLabel={`${title}. ${note}`} style={{ flex: 1 }} testID={testID}>
      <View style={{ minHeight: 104, borderRadius: t.radius.card, padding: t.space[2] + 2, gap: t.space[2], justifyContent: 'space-between', backgroundColor: locked ? t.colors.surfaceRaised : t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
        <Ionicons name={locked ? 'lock-closed-outline' : icon} size={24} color={locked ? t.colors.textMuted : t.colors.text} />
        <View>
          {/* One line that shrinks to the tile: a single long word would otherwise break in the middle. */}
          <Text variant="label" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{title}</Text>
          <Text variant="caption" tone="muted" numberOfLines={3}>{note}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** One of the round shortcuts: four in a row, three where the words would not fit. */
function Shortcut({ icon, label, onPress, testID }: { icon: IconName; label: string; onPress: () => void; testID: string }) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  return (
    <PressableScale onPress={onPress} accessibilityRole="link" accessibilityLabel={label} testID={testID} containerStyle={{ width: width / Math.min(fontScale || 1, 1.3) < 350 ? '33.33%' : '25%' }} style={{ alignItems: 'center', gap: 6, paddingHorizontal: 2 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
        <Icon name={icon} size={24} />
      </View>
      <Text variant="caption" weight="semibold" center numberOfLines={2} maxFontSizeMultiplier={1.3}>{label}</Text>
    </PressableScale>
  );
}

/** The next gaming session, as one card near the top. */
function NextSession({ s }: { s: GamingSessionCard }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const when = shortWhen(s.startsAt, i18n.language);
  const seats = tr('gaming.seats', { players: s.players, capacity: s.capacity });
  return (
    <PressableScale onPress={() => go(paths.session(s.slug))} accessibilityRole="button" accessibilityLabel={[s.title, when, seats].filter(Boolean).join(', ')} testID="gaming-next-session">
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <View style={{ flex: 1, gap: 2 }}>
          {when ? <Text variant="caption" weight="semibold" tone="muted">{when}</Text> : null}
          <Text variant="heading" weight="bold" numberOfLines={2}>{s.title}</Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>{[s.game, s.platform, seats].filter(Boolean).join(' · ')}</Text>
        </View>
        <Icon name="chevron-right" size={20} color={t.colors.textMuted} />
      </Card>
    </PressableScale>
  );
}

/**
 * The Gaming Hub: the games first, the next session, the three places to go, every
 * shortcut in view, then communities, guilds, guild challenges and more sessions.
 * Tournaments and the leaderboard open when the gaming communities reach the
 * member threshold. Every link opens an app screen.
 */
export function GamingHubScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const hub = useGamingHub();
  const pull = usePullRefresh(hub.refetch);
  const tile = Math.min(150, (width - t.space[4] * 2 - t.space[3] * 2) / 2.6);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="gaming-hub">
      <OfflineBanner />
      <Header title={tr('gaming.title')} />
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ padding: t.space[4], gap: t.space[6], paddingBottom: t.space[8] }}>
        <Loading query={hub}>
          {() => {
            const data = hub.data!;
            const locked = isLocked(data.unlock);
            const genres = genresOf(data.games);
            const games = popularGames(data.games);
            const drawings = drawingsFor(games);
            const communityArt = drawingsFor(data.communities, drawings);
            const [next, ...later] = data.sessions;
            const shortcuts: { icon: IconName; key: string; path: string }[] = [
              { icon: 'target', key: 'matchFinder', path: paths.matchFinder() },
              { icon: 'clock', key: 'sessions', path: paths.sessions() },
              { icon: 'shield-check', key: 'guilds', path: paths.guilds() },
              { icon: 'users', key: 'squads', path: paths.groups },
              { icon: 'gamepad-2', key: 'games', path: paths.games },
              { icon: 'flag', key: 'competitions', path: paths.competitions },
              { icon: 'user', key: 'profile', path: paths.me() },
              { icon: 'plus', key: 'registerGuild', path: paths.registerGuild() },
              ...(locked ? [] : [{ icon: 'trophy' as const, key: 'createTournament', path: paths.newTournament }]),
            ];
            return (
              <>
                {games.length ? (
                  <HRail gap={t.space[3]} contentContainerStyle={{ alignItems: 'flex-start' }} accessibilityLabel={tr('gaming.popular')} testID="gaming-games">
                    {games.map((g) => <GameTile key={g.slug} game={g} width={tile} drawing={drawings[g.slug]} />)}
                  </HRail>
                ) : (
                  <Empty text={tr('gaming.empty.games')} />
                )}

                {next ? <NextSession s={next} /> : null}

                <View style={{ gap: t.space[3] }}>
                  <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                    <Tile icon="people-outline" title={tr('gaming.tiles.communities')} note={tr('gaming.tiles.communitiesNote')} onPress={() => openCommunities()} testID="gaming-tile-communities" />
                    <Tile icon="trophy-outline" title={tr('gaming.tiles.tournaments')} note={locked ? tr('gaming.tiles.locked') : tr('gaming.tiles.tournamentsNote')} onPress={() => go(paths.tournaments)} locked={locked} testID="gaming-tile-tournaments" />
                    <Tile icon="podium-outline" title={tr('gaming.tiles.leaderboard')} note={locked ? tr('gaming.tiles.locked') : tr('gaming.tiles.leaderboardNote')} onPress={() => go(paths.leaderboards())} locked={locked} testID="gaming-tile-leaderboard" />
                  </View>
                  {locked && data.unlock ? (
                    <View style={{ gap: t.space[2] }}>
                      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: unlockPercent(data.unlock) }} testID="gaming-progress" style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: t.colors.border }}>
                        <View style={{ width: `${unlockPercent(data.unlock)}%`, height: 8, borderRadius: 4, backgroundColor: t.colors.success }} />
                      </View>
                      <Text variant="caption" tone="muted" testID="gaming-locked">
                        {tr('gaming.lockedNote', { threshold: data.unlock.threshold.toLocaleString(), members: data.unlock.members.toLocaleString() })}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[4] }}>
                  {shortcuts.map((x) => <Shortcut key={x.key} icon={x.icon} label={tr(`gaming.more.${x.key}`)} onPress={() => go(x.path)} testID={`gaming-go-${x.key}`} />)}
                </View>

                <View style={{ gap: t.space[2] }}>
                  {data.stats.players > 0 || data.stats.verifiedGuilds > 0 ? (
                    <Text variant="caption" tone="muted" center>{`${tr('gaming.cards', { count: data.stats.players })} · ${tr('gaming.verifiedGuilds', { count: data.stats.verifiedGuilds })}`}</Text>
                  ) : null}
                  <Button label={tr('gaming.createProfile')} variant="secondary" onPress={() => go(paths.me({ tab: 'cards', newCard: true }))} />
                </View>

                <Section title={tr('gaming.communities')} more={tr('gaming.seeAll')} onMore={() => openCommunities()}>
                  {genres.length > 1 ? (
                    <Chips label={tr('gaming.genre')} selected="" onSelect={(g) => openCommunities(g ? { genre: g } : {})} items={[{ key: '', label: tr('gaming.all') }, ...genres.map((g) => ({ key: g, label: g }))]} />
                  ) : null}
                  {data.communities.length ? data.communities.map((c) => <CommunityRow key={c.slug} c={c} drawing={communityArt[c.slug]} />) : <Empty text={tr('gaming.empty.communities')} />}
                  <Pressable onPress={() => go(paths.suggest('GAMING', 'world'))} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text weight="semibold" style={{ color: t.colors.primary }}>{tr('gaming.request')}</Text>
                  </Pressable>
                </Section>

                {!locked ? (
                  <Section title={tr('gaming.tournaments')} more={tr('gaming.seeAll')} onMore={() => go(paths.tournaments)}>
                    {data.tournaments.length ? data.tournaments.map((x) => <TournamentRow key={x.slug} x={x} />) : <Empty text={tr('gaming.empty.tournaments')} />}
                  </Section>
                ) : null}

                <Section title={tr('gaming.guilds')} more={tr('gaming.seeAll')} onMore={() => go(paths.guilds())}>
                  {data.guilds.length ? data.guilds.map((g) => <GuildRow key={g.slug} g={g} />) : <Empty text={tr('gaming.empty.guilds')} />}
                </Section>

                <Section title={tr('gaming.challenges')} more={tr('gaming.seeAll')} onMore={() => go(paths.competitions)}>
                  {data.guildMatches.length ? data.guildMatches.map((m) => <MatchRow key={m.id} m={m} />) : <Empty text={tr('gaming.empty.challenges')} />}
                </Section>

                {!locked && data.leaderboard.length ? (
                  <Section title={tr('gaming.leaderboard')} more={tr('gaming.seeAll')} onMore={() => go(paths.leaderboards())}>
                    <Card>{data.leaderboard.map((r) => <LeaderRow key={r.guild.slug} r={r} />)}</Card>
                  </Section>
                ) : null}

                {later.length ? (
                  <Section title={tr('gaming.sessions')} more={tr('gaming.seeAll')} onMore={() => go(paths.sessions())}>
                    {later.map((s) => <SessionRow key={s.slug} s={s} />)}
                  </Section>
                ) : null}

                <Pressable onPress={() => go(paths.legal)} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text variant="caption" tone="muted" center>{tr('gaming.rules')}</Text>
                </Pressable>
              </>
            );
          }}
        </Loading>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Gaming communities: ordinary Enhakkore communities whose topic is a game, with search and genres. */
export function GamingCommunitiesScreen({ initial }: { initial: CommunityFilters }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const [filters, setFilters] = useState<CommunityFilters>(initial);
  const [text, setText] = useState(initial.q ?? '');
  const list = useGamingCommunities(filters);
  const pull = usePullRefresh(list.refetch);
  const genres = list.data?.genres ?? [];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="gaming-communities">
      <OfflineBanner />
      <Header title={list.data?.game ? tr('gaming.gameCommunities', { game: list.data.game.name }) : tr('gaming.communities')} />
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], gap: t.space[3], paddingBottom: t.space[8] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], borderRadius: 999, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, paddingHorizontal: t.space[3], minHeight: 48 }}>
          <Ionicons name="search" size={18} color={t.colors.textMuted} />
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => setFilters((f) => ({ ...f, q: text.trim() || undefined }))}
            placeholder={tr('gaming.search')}
            placeholderTextColor={t.colors.textFaint}
            returnKeyType="search"
            accessibilityLabel={tr('gaming.search')}
            style={{ flex: 1, color: t.colors.text, fontSize: 16, minHeight: 44 }}
            testID="gaming-search"
          />
        </View>
        {genres.length > 1 ? (
          <Chips label={tr('gaming.genre')} selected={filters.genre ?? ''} onSelect={(g) => setFilters((f) => ({ ...f, genre: g || undefined }))} items={[{ key: '', label: tr('gaming.all') }, ...genres.map((g) => ({ key: g, label: g }))]} />
        ) : null}
        <Loading query={list}>
          {() => (list.data!.items.length ? list.data!.items.map((c) => <CommunityRow key={c.slug} c={c} />) : <Empty text={tr('gaming.empty.search')} />)}
        </Loading>
        <Pressable onPress={() => go(paths.suggest('GAMING', 'world'))} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text weight="semibold" style={{ color: t.colors.primary }}>{tr('gaming.request')}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

/** One game's own hub: its communities, guilds, guild challenges, tournaments, sessions and leaderboard. */
export function GameScreen({ slug }: { slug: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const game = useGame(slug);
  const hub = useGamingHub();
  const pull = usePullRefresh(game.refetch);
  const locked = isLocked(hub.data?.unlock);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="gaming-game">
      <OfflineBanner />
      <Header title={game.data?.game.name ?? tr('gaming.game')} />
      <ScrollView refreshControl={<PullRefresh {...pull} tintColor={t.colors.primary} />} contentContainerStyle={{ padding: t.space[4], gap: t.space[6], paddingBottom: t.space[8] }}>
        <Loading query={game}>
          {() => {
            const d = game.data!;
            const g = d.game;
            const cover = absolute(g.coverImage);
            return (
              <>
                <View style={{ gap: t.space[3] }}>
                  {cover ? <Image source={{ uri: cover }} style={{ width: '100%', height: 170, borderRadius: t.radius.card }} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
                  <Text tone="muted">
                    {`${tr('gaming.cards', { count: g.players })} · ${g.supportsGuilds ? tr('gaming.verifiedGuilds', { count: d.guilds.length }) : tr('gaming.noGuilds')}`}
                  </Text>
                  {g.description ? <Text>{g.description}</Text> : null}
                  {g.modes.length ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {g.modes.map((m) => <Badge key={m.key} label={m.label} />)}
                    </View>
                  ) : null}
                  <Button label={tr('gaming.createCard', { game: g.name })} onPress={() => go(paths.me({ tab: 'cards', newCard: true, game: g.id }))} />
                  <Button label={tr('gaming.findPlayers')} variant="secondary" onPress={() => go(paths.matchFinder(g.slug))} />
                  {g.supportsGuilds ? <Button label={tr('gaming.registerGuild')} variant="ghost" onPress={() => go(paths.registerGuild(g.id))} /> : null}
                </View>

                <Section title={tr('gaming.communities')} more={tr('gaming.seeAll')} onMore={() => openCommunities({ game: g.slug })}>
                  {d.communities.length ? d.communities.map((c) => <CommunityRow key={c.slug} c={{ ...c, coverImage: c.coverImage ?? g.coverImage, game: { name: g.name, slug: g.slug } }} />) : <Empty text={tr('gaming.empty.communities')} />}
                </Section>

                {!locked ? (
                  <Section title={tr('gaming.tournaments')}>
                    {d.tournaments.length ? d.tournaments.map((x) => <TournamentRow key={x.slug} x={x} />) : <Empty text={tr('gaming.empty.gameTournaments', { game: g.name })} />}
                  </Section>
                ) : null}

                {g.supportsGuilds ? (
                  <Section title={tr('gaming.gameGuilds', { game: g.name })} more={tr('gaming.seeAll')} onMore={() => go(paths.guilds(g.slug))}>
                    {d.guilds.length ? d.guilds.map((x) => <GuildRow key={x.slug} g={x} />) : <Empty text={tr('gaming.empty.guilds')} />}
                  </Section>
                ) : null}

                {d.guildMatches.length ? (
                  <Section title={tr('gaming.challenges')}>
                    {d.guildMatches.map((m) => <MatchRow key={m.id} m={m} />)}
                  </Section>
                ) : null}

                {d.sessions.length ? (
                  <Section title={tr('gaming.sessions')}>
                    {d.sessions.map((s) => <SessionRow key={s.slug} s={s} />)}
                  </Section>
                ) : null}

                {!locked && g.supportsGuilds && d.leaderboard.length ? (
                  <Section title={tr('gaming.leaderboard')} more={tr('gaming.seeAll')} onMore={() => go(paths.leaderboards(g.slug))}>
                    <Card>{d.leaderboard.map((r) => <LeaderRow key={r.guild.slug} r={r} />)}</Card>
                  </Section>
                ) : null}
              </>
            );
          }}
        </Loading>
      </ScrollView>
    </SafeAreaView>
  );
}

const GUILD_FILTERS = ['', 'yes', 'no'] as const;

/** Games Directory: search, genre, guild support and order; each game opens its own hub. */
export function GamesScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { width } = useWindowDimensions();
  const hub = useGamingHub();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [guilds, setGuilds] = useState<(typeof GUILD_FILTERS)[number]>('');
  const [sort, setSort] = useState<GameSort>('');
  const [sheet, setSheet] = useState(false);
  const tile = (width - t.space[4] * 2 - t.space[3]) / 2;
  const all = hub.data?.games ?? [];
  const types = genresOf(all).sort();
  return (
    <GamingPage title={tr('gaming.more.games')} testID="gaming-games" refresh={hub.refetch}>
      <SearchBox value={q} onChange={setQ} placeholder={tr('gaming.games.search')} testID="gaming-games-search" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
        <FilterChip label={tr('gaming.games.allTypes')} value={type || undefined} onPress={() => setSheet(true)} />
        <ChipRow label={tr('gaming.games.order')} value={sort} onChange={setSort} items={[['', tr('gaming.games.az')], ['popular', tr('gaming.games.popular')]]} />
      </View>
      <ChipRow label={tr('gaming.games.guilds')} value={guilds} onChange={setGuilds} items={GUILD_FILTERS.map((k) => [k, tr(`gaming.games.guild.${k || 'any'}`)] as [(typeof GUILD_FILTERS)[number], string])} />
      <Loading query={hub}>
        {() => {
          const games = filterGames(all, { q, type, guilds, sort });
          return games.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[3] }}>
              {games.map((g) => <GameTile key={g.slug} game={g} width={tile} />)}
            </View>
          ) : (
            <Empty text={tr('gaming.games.none')} />
          );
        }}
      </Loading>
      <PickSheet visible={sheet} title={tr('gaming.games.type')} value={type} onClose={() => setSheet(false)} onPick={setType} items={[{ key: '', label: tr('gaming.games.allTypes') }, ...types.map((x) => ({ key: x, label: x }))]} />
    </GamingPage>
  );
}
