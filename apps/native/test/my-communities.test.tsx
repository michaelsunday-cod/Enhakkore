/* My communities: joined and looked after, a search over both, and the pictures and unread counts Chats has. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { initI18n } from '@/core/i18n';
import { isReady } from '@/core/links';
import { MyCommunitiesScreen, myCommunities } from '@/features/account/MyCommunitiesScreen';

const mockGet = jest.fn();
const mockGroups = jest.fn();
jest.mock('@/core/api', () => ({ api: { chats: { groups: () => mockGroups() } }, client: { get: (p: string) => mockGet(p) } }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useFocusEffect: () => undefined };
});
const { router } = jest.requireMock('expo-router');

const at = (slug: string) => `/experiences/communities/${slug}`;
const rows = [
  { name: 'Waiting Hikers', href: at('hikers'), role: 'MEMBER', status: 'PENDING' },
  { name: 'Savanna Runners', href: at('runners'), role: 'MEMBER', status: 'ACTIVE' },
  { name: 'Chess Club', href: at('chess'), role: 'OWNER', status: 'ACTIVE' },
  { name: 'Coco Beach Swimmers', href: at('swim'), role: 'MODERATOR', status: 'ACTIVE' },
];
const answer = (communities: unknown[]) => ({ upcoming: [], past: [], teams: [], communities, eventPlans: [], published: [], savedCount: 0 });
let client: QueryClient;
const open = () => render(<QueryClientProvider client={client}><MyCommunitiesScreen /></QueryClientProvider>);

beforeAll(() => initI18n('en'));
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  mockGet.mockReset().mockResolvedValue(answer(rows));
  mockGroups.mockReset().mockResolvedValue({ items: [{ href: at('runners'), image: 'https://x.test/run.jpg', unreadCount: 3 }] });
  router.push.mockClear();
  router.navigate.mockClear();
});
afterEach(() => client.clear());

test('each one knows who looks after it, and those waiting come last', () => {
  const list = myCommunities(rows, [{ href: at('runners'), image: 'https://x.test/run.jpg', unreadCount: 3 }]);
  expect(list.map((c) => [c.name, c.run, c.unread])).toEqual([['Savanna Runners', false, 3], ['Chess Club', true, 0], ['Coco Beach Swimmers', true, 0], ['Waiting Hikers', false, 0]]);
});

test('two tabs with true numbers; a row opens its community', async () => {
  await open();
  await screen.findByText('Joined 1');
  expect(screen.getByText('I run 2')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('my-community-runners').props.accessibilityLabel).toBe('Savanna Runners, 3 unread messages'));
  expect(screen.getByTestId('my-community-hikers').props.accessibilityLabel).toBe('Waiting Hikers, Pending');
  expect(screen.queryByTestId('my-community-chess')).toBeNull();
  await fireEvent.press(screen.getByTestId('my-community-runners'));
  expect(router.push).toHaveBeenCalledWith('/communities/runners');
  await fireEvent.press(screen.getByTestId('my-communities-tab-run'));
  expect(screen.getByTestId('my-community-chess')).toBeTruthy();
  expect(screen.queryByTestId('my-community-runners')).toBeNull();
});

test('the search looks in both tabs, and a name nobody has can be cleared', async () => {
  await open();
  await screen.findByText('Joined 1');
  await fireEvent.changeText(screen.getByTestId('my-communities-search'), 'CHESS');
  expect(screen.getByTestId('my-community-chess')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('my-communities-search'), 'zzz');
  expect(screen.getByText('No community with that name.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Clear search'));
  expect(screen.getByTestId('my-community-runners')).toBeTruthy();
});

test('in none yet: it says so and leads to finding one; a failure can be tried again', async () => {
  mockGet.mockResolvedValueOnce(answer([]));
  const first = await open();
  await screen.findByText('You are not in a community yet.');
  await fireEvent.press(screen.getByText('Find a community'));
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ tab: 'communities' }) }));
  await first.unmount();
  client.clear();
  mockGet.mockRejectedValueOnce(new Error('offline'));
  await open();
  await fireEvent.press(await screen.findByText('Try again'));
  await screen.findByText('Joined 1');
});

test('the app has the page', () => expect(isReady('/account/communities')).toBe(true));
