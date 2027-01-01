/* The Gaming Hub: games first with our own drawings, the next session, and every shortcut in view. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { initI18n } from '@/core/i18n';
import { drawingsFor, groundFor, lettersOf } from '@/features/gaming/GameArt';
import { GamingHubScreen, Tile } from '@/features/gaming/GamingScreens';
import { buildTheme } from '@/ui/theme';

const mockHub = jest.fn();
jest.mock('@/core/api', () => ({ api: { gaming: { hub: () => mockHub() } }, client: { get: async () => ({ items: [] }) } }));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { id: 'me' } }) }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useLocalSearchParams: () => ({}), useFocusEffect: () => undefined };
});
const { router } = jest.requireMock('expo-router');

const game = (slug: string, name: string, players = 0, coverImage: string | null = null) => ({ id: slug, slug, name, players, coverImage, featured: true, group: 'Console', guilds: 0 });
const session = (slug: string, title: string) => ({ id: slug, slug, title, game: 'eFootball', platform: 'PS5', startsAt: '2027-02-01T16:00:00Z', capacity: 8, players: 3 });
const hub = (over = {}) => ({
  games: [game('minecraft', 'Minecraft', 12), game('terraria', 'Terraria'), game('efootball', 'eFootball', 4)], communities: [], guilds: [], guildMatches: [], tournaments: [], leaderboard: [],
  sessions: [session('friday', 'Friday night'), session('sunday', 'Sunday cup')], stats: { players: 0, verifiedGuilds: 0 }, unlock: { threshold: 100, members: 25, unlocked: false }, ...over,
});
let client: QueryClient;
const open = async (data = hub()) => {
  mockHub.mockResolvedValue(data);
  await render(<QueryClientProvider client={client}><GamingHubScreen /></QueryClientProvider>);
  await screen.findByTestId('gaming-games');
};
beforeAll(() => initI18n('en'));
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  router.push.mockClear();
});
afterEach(() => client.clear());

test('a game without a picture gets our own drawing, and no drawing is used twice', async () => {
  const given = drawingsFor([game('a', 'Minecraft'), game('b', 'Terraria'), game('c', 'EA FC 27'), game('d', 'eFootball'), game('e', 'Forza', 0, 'https://x.test/f.jpg')]);
  expect(given).toEqual({ a: 'blocks', c: 'goal' });
  await open();
  expect(screen.getAllByTestId('game-drawing-blocks', { includeHiddenElements: true })).toHaveLength(1);
  expect(screen.getByTestId('gaming-game-minecraft').props.accessibilityLabel).toMatch(/^Minecraft, 12/);
  expect(lettersOf('Call of Duty')).toBe('CO');
});

test('a community wears its own game\'s drawing, never another game\'s', () => {
  const shown = drawingsFor([game('free-fire', 'Free Fire')]);
  const of = (slug: string, name: string, own: string) => ({ slug, name, game: { slug: own } });
  expect(drawingsFor([of('f', 'Fortnite Community', 'fortnite'), of('ff', 'Free Fire Community', 'free-fire'), of('m', 'Minecraft Community', 'minecraft')], shown)).toEqual({ ff: 'island', m: 'blocks' });
});

test('the letters are readable on every ground', () => {
  const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  for (const name of 'abcdefghijklmnopqrstuvwxyz') {
    const [x, y] = groundFor(name).map(light).sort((a, b) => b - a);
    expect((x! + 0.05) / (y! + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});

test('the next session stands near the top and is not repeated below', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('gaming-next-session'));
  expect(router.push).toHaveBeenLastCalledWith(expect.stringContaining('friday'));
  expect(screen.getAllByText('Friday night')).toHaveLength(1);
  expect(screen.getByText('Sunday cup')).toBeTruthy();
});

test('every shortcut is there; making a tournament only once tournaments are open', async () => {
  await open();
  for (const key of ['matchFinder', 'sessions', 'guilds', 'squads', 'games', 'competitions', 'profile', 'registerGuild']) {
    router.push.mockClear();
    await fireEvent.press(screen.getByTestId(`gaming-go-${key}`));
    expect(router.push).toHaveBeenCalledTimes(1);
  }
  expect(screen.queryByTestId('gaming-go-createTournament')).toBeNull();
  expect(screen.getByTestId('gaming-progress').props.accessibilityValue).toMatchObject({ now: 25 });
});

test('open to all: no progress bar, and a tournament can be made', async () => {
  await open(hub({ unlock: { threshold: 100, members: 120, unlocked: true } }));
  expect(screen.getByTestId('gaming-go-createTournament')).toBeTruthy();
  expect(screen.queryByTestId('gaming-progress')).toBeNull();
});

test('a tile is light, not black', async () => {
  await render(<Tile icon="trophy-outline" title="Tournaments" note="Compete" testID="tile" />);
  const colours = buildTheme().colors;
  const backs = JSON.stringify(screen.toJSON());
  expect(backs).toContain(colours.surface);
  expect(StyleSheet.flatten(screen.getByText('Tournaments').props.style).color).toBe(colours.text);
});
