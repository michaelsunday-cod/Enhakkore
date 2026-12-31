/* My Account: the card stack, the short groups with everything still in them, and language in Settings. */
import type { MemberPass } from '@enhakkore/api-client';
import type { PublicUser } from '@enhakkore/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { initI18n } from '@/core/i18n';
import { AccountScreen } from '@/features/account/AccountScreen';
import { joinedCommunities, nextPass } from '@/features/account/accountCards';
import { CardStack, depthOf, shadeAt, stepsTo } from '@/features/account/CardStack';
import { accountGroups, changesOf, formFrom, menuFor } from '@/features/account/data';
import { who } from '@/features/account/hosting';
import { ConfirmProvider } from '@/ui';
import { render } from './midnight';

const mockPush = jest.fn();
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined), impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-router', () => {
  const router = { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), canGoBack: () => true, replace: jest.fn() };
  return { router, useRouter: () => router };
});

const user = (extra: Partial<PublicUser> = {}): PublicUser => ({
  id: 'u1', name: 'Asha Juma', email: 'asha@example.com', role: 'MEMBER' as PublicUser['role'], status: 'ACTIVE' as PublicUser['status'],
  avatarUrl: null, country: 'Tanzania', city: 'Arusha', bio: null, createdAt: '2026-01-10T00:00:00Z', organizerId: null, username: 'asha', emailVerified: true, ...extra,
});
let mockUser: PublicUser;
const mockSignOut = jest.fn(async () => undefined);
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: mockUser, signOut: mockSignOut, setUser: jest.fn() }) }));

const mockPasses = jest.fn();
const mockGet = jest.fn();
const mockChats = jest.fn();
jest.mock('@/core/api', () => ({
  api: {
    me: { notifications: async () => ({ items: [], counts: { unread: 3, messages: 0, requests: 0, updates: 3 } }) },
    passes: { mine: () => mockPasses() },
    chats: { groups: () => mockChats() },
  },
  client: { get: (path: string) => mockGet(path) },
}));

const soon = new Date(Date.now() + 86_400_000).toISOString();
const pass = (extra: Partial<MemberPass>): MemberPass => ({ id: 'p', reference: 'PASS-1', title: 'Beach run', holderName: 'Asha', startsAt: soon, location: 'Coco Beach', listingType: 'EVENT', status: 'VALID', checkedInAt: null, qrValue: 'x', verification: 'QR', ...extra });

beforeAll(() => initI18n('en'));
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = user();
  mockPasses.mockResolvedValue({ items: [] });
  mockChats.mockResolvedValue({ items: [] });
  mockGet.mockImplementation(async (path: string) => (path === '/gaming/cards/mine' ? { items: [] } : { upcoming: [], past: [], teams: [], communities: [], eventPlans: [], published: [], savedCount: 0 }));
});

const open = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <GestureHandlerRootView>
      <QueryClientProvider client={client}>
        <ConfirmProvider><AccountScreen /></ConfirmProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>,
  );
  await act(async () => undefined);
};
const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel as string;

describe('the stack', () => {
  const three = ['a', 'b', 'c', 'd'];
  const onOpen = jest.fn();
  const Stack = () => (
    <GestureHandlerRootView>
      <CardStack testID="s" cards={three.map((key) => ({ key, icon: 'user' as const, title: `Card ${key}`, summary: `about ${key}`, onPress: () => onOpen(key), render: () => <Text>{`inside ${key}`}</Text> }))} />
    </GestureHandlerRootView>
  );
  const at = () => [screen.getByTestId('s-name').props.children, screen.getByTestId('s-at').props.children];
  const swipe = async (move: object, end: object) => {
    await act(async () => fireGestureHandler(getByGestureTestId('s-pan') as never, [{ state: State.BEGAN, translationX: 0, translationY: 0 }, { state: State.ACTIVE, translationX: 0, translationY: 0, ...move }, move, { state: State.END, ...move, ...end }] as never));
    await act(async () => { await jest.advanceTimersByTimeAsync(1500); });
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('places count round, and the shorter way is taken', () => {
    expect([0, 1, 2, 3].map((i) => depthOf(i, 1, 4))).toEqual([3, 0, 1, 2]);
    expect(depthOf(3, -1, 4)).toBe(0);
    expect([stepsTo(0, 1, 4), stepsTo(0, 2, 4), stepsTo(0, 3, 4), stepsTo(3, 0, 4)]).toEqual([1, 2, -1, 1]);
  });

  test('a strip brings its card forward; only the front card opens', async () => {
    await render(<Stack />);
    expect(at()).toEqual(['Card a', '1 of 4']);
    expect(screen.queryByText('inside c')).toBeNull(); // Not read out while it is behind.
    await fireEvent.press(screen.getByTestId('card-c'));
    expect(onOpen).not.toHaveBeenCalled();
    expect(at()).toEqual(['Card c', '3 of 4']);
    expect(screen.getByText('inside c')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-c'));
    expect(onOpen).toHaveBeenCalledWith('c');
  });

  test('previous and next go round', async () => {
    await render(<Stack />);
    await fireEvent.press(screen.getByTestId('s-previous'));
    expect(at()).toEqual(['Card d', '4 of 4']);
    await fireEvent.press(screen.getByTestId('s-next'));
    expect(at()).toEqual(['Card a', '1 of 4']);
  });

  test('a swipe to either side moves on; a small one does not, and up or down is left to the page', async () => {
    await render(<Stack />);
    await swipe({ translationX: -150, translationY: 0 }, { velocityX: 0, velocityY: 0 });
    expect(at()).toEqual(['Card b', '2 of 4']);
    await swipe({ translationX: 0, translationY: -90 }, { velocityX: 0, velocityY: 0 });
    expect(at()).toEqual(['Card b', '2 of 4']);
    await swipe({ translationX: 90, translationY: 0 }, { velocityX: 0, velocityY: 0 });
    expect(at()).toEqual(['Card c', '3 of 4']);
    await swipe({ translationX: 20, translationY: 0 }, { velocityX: 0, velocityY: 0 });
    expect(at()).toEqual(['Card c', '3 of 4']);
  });

  test('See all opens every card as a list', async () => {
    await render(<Stack />);
    await fireEvent.press(screen.getByTestId('s-all'));
    for (const key of three) expect(screen.getByText(`inside ${key}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('card-d'));
    expect(onOpen).toHaveBeenLastCalledWith('d');
    await fireEvent.press(screen.getByTestId('s-all'));
    expect(screen.queryByText('inside d')).toBeNull();
  });
});

describe('what the cards say', () => {
  test('the next pass is the soonest valid one still to come', () => {
    const now = +new Date('2027-01-10T12:00:00Z');
    const at = (reference: string, startsAt: string | null, status = 'VALID') => pass({ reference, startsAt, status });
    expect(nextPass([], now)).toBeNull();
    expect(nextPass([at('late', '2027-03-01T08:00:00Z'), at('soon', '2027-01-12T08:00:00Z'), at('gone', '2027-01-11T08:00:00Z', 'CANCELLED')], now)!.reference).toBe('soon');
    expect(nextPass([at('soon', '2027-01-12T08:00:00Z'), at('today', '2027-01-10T08:00:00Z')], now)!.reference).toBe('today');
    expect(nextPass([at('used', '2027-01-12T08:00:00Z', 'CHECKED_IN')], now)).toBeNull();
    expect(nextPass([at('open', null), at('trip', '2027-01-08T08:00:00Z')], now)!.reference).toBe('trip');
  });

  test('communities: only the ones joined, with the picture of their own chat', () => {
    const rows = [
      { name: 'Runners', href: '/experiences/communities/runners', role: 'MEMBER', status: 'ACTIVE' },
      { name: 'Books', href: '/experiences/communities/books', role: 'MEMBER', status: 'PENDING' },
      { name: 'Chess', href: '/experiences/communities/chess', role: 'OWNER' },
    ];
    const list = joinedCommunities(rows, [{ href: '/experiences/communities/runners', image: 'https://res.cloudinary.com/x/run.jpg' }]);
    expect(list.map((c) => [c.name, c.uri])).toEqual([['Runners', 'https://res.cloudinary.com/x/run.jpg'], ['Chess', null]]);
  });

  test('real data on each card, and each opens its own screen', async () => {
    mockPasses.mockResolvedValue({ items: [pass({})] });
    mockGet.mockImplementation(async (path: string) =>
      path === '/gaming/cards/mine'
        ? { items: [{ id: 'g', game: { name: 'eFootball' }, guild: null, gameUsername: 'AshaFC', record: { played: 3, wins: 2, draws: 1, losses: 0 } }] }
        : { upcoming: [], past: [], teams: [], communities: [{ name: 'Runners', href: '/experiences/communities/runners', role: 'MEMBER', status: 'ACTIVE' }], eventPlans: [], published: [], savedCount: 0 });
    await open();
    expect(label('card-member')).toBe('Member card. asha. Asha Juma. Arusha, Tanzania. Member since Jan 2026');
    await fireEvent.press(screen.getByTestId('card-stack-all'));
    await waitFor(() => expect(label('card-pass')).toMatch(/^Next pass\. Beach run\. .*Coco Beach$/));
    expect(label('card-gaming')).toBe('Gaming card. AshaFC. eFootball. W 2 · D 1 · L 0');
    expect(label('card-communities')).toBe('My communities. 1 community. Runners');
    for (const key of ['member', 'pass', 'gaming', 'communities']) await fireEvent.press(screen.getByTestId(`card-${key}`));
    expect(mockPush.mock.calls.map((c) => c[0])).toEqual(['/members/asha', '/account/passes/PASS-1', '/gaming/me?tab=cards', '/account/experiences?tab=groups']);
  });

  test('nothing yet: each card says so and leads somewhere; no username leads to choosing one', async () => {
    mockUser = user({ username: null });
    await open();
    await fireEvent.press(screen.getByTestId('card-stack-all'));
    await waitFor(() => expect(label('card-pass')).toMatch(/No passes yet/));
    expect(label('card-member')).toMatch(/Asha Juma\. Choose a username/);
    for (const key of ['member', 'pass', 'gaming']) await fireEvent.press(screen.getByTestId(`card-${key}`));
    expect(mockPush.mock.calls.map((c) => c[0])).toEqual(['/account/profile', '/', '/gaming/me?tab=cards&new=1']);
  });

  test('while one waits and one fails, the rest of the page is there', async () => {
    mockPasses.mockReturnValue(new Promise(() => undefined));
    mockGet.mockRejectedValue(new Error('offline'));
    await open();
    await fireEvent.press(screen.getByTestId('card-stack-all'));
    expect(within(screen.getByTestId('card-pass')).getByTestId('card-waiting')).toBeTruthy();
    await waitFor(() => expect(label('card-gaming')).toMatch(/couldn't load/));
    expect(screen.getByTestId('menu-reservations')).toBeTruthy();
  });
});

describe('the groups', () => {
  test('four, five rows at most, and every destination exactly once', () => {
    for (const person of [user(), user({ username: null }), null]) {
      const groups = accountGroups(person);
      expect(groups).toHaveLength(4);
      for (const g of groups) expect(g.items.length + (g.more.length ? 1 : 0)).toBeLessThanOrEqual(5);
      const placed = groups.flatMap((g) => [...g.items, ...g.more]);
      const all = menuFor(person).flatMap((g) => g.items);
      expect(placed.map((i) => i.key).sort()).toEqual(all.map((i) => i.key).sort());
      expect(placed).toEqual(expect.arrayContaining(all));
    }
  });

  test('a row opens its screen; More holds the rest, with deleting in it', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('menu-trips'));
    expect(mockPush).toHaveBeenLastCalledWith('/account/trips');
    await fireEvent.press(screen.getByTestId('account-bell'));
    expect(mockPush).toHaveBeenLastCalledWith('/account/notifications');
    await fireEvent.press(screen.getByTestId('menu-more-profile'));
    await fireEvent.press(await screen.findByTestId('account-more-delete'));
    expect(mockPush).toHaveBeenLastCalledWith('/account/delete');
  });

  test('signing out asks first', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('account-sign-out'));
    expect(mockSignOut).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('confirm-ok'));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  });

  test('the email reminder is one row that opens into the form', async () => {
    mockUser = user({ emailVerified: false });
    await open();
    expect(screen.queryByTestId('verify-email-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('verify-email-open'));
    expect(screen.getByTestId('verify-email-input')).toBeTruthy();
  });
});

test('usernames show plain, and typing one with @ still works', () => {
  expect(who({ name: 'Asha Juma', username: 'asha' })).toBe('asha');
  expect(who({ name: 'Asha Juma', username: null })).toBe('Asha Juma');
  expect(changesOf(user(), { ...formFrom(user()), username: '@Asha2' })).toEqual({ username: 'asha2' });
});

test('the words stay readable on every card of the stack, however far back it stands', () => {
  const lum = (c: string) => {
    const v = (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g)!.slice(0, 3).map(Number)).map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
  };
  const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  for (const [ground, words] of [['#0a0a0a', '#ffffff'], ['#ffffff', '#0a0a0a']] as const)
    for (const at of [0, 1, 2, 3]) expect(contrast(shadeAt(at, ground, words), words)).toBeGreaterThanOrEqual(4.5);
});
