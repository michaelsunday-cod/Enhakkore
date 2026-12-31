/* Controls that did nothing, acted without asking, or left the member waiting after a failure (findings P1-29 to P1-62). */
import { ApiError } from '@enhakkore/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Text } from 'react-native';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { initI18n } from '@/core/i18n';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { notificationTarget } from '@/features/account/records';
import { useAccountCards } from '@/features/account/accountCards';
import { PrivacyScreen } from '@/features/account/PrivacyScreen';
import { ManageCommunityScreen } from '@/features/communities/ManageCommunityScreen';
import { ExperiencesScreen } from '@/features/experiences/ExperiencesScreen';
import { ExploreList } from '@/features/explore/ExploreList';
import { ExploreScreen } from '@/features/explore/ExploreScreen';
import { MyGamingScreen } from '@/features/gaming/MyGamingScreen';
import { TournamentScreen } from '@/features/gaming/TournamentScreens';
import { Sessions } from '@/features/happenings/Sessions';
import { HostHomeScreen } from '@/features/host/HostHomeScreen';
import { EMPTY } from '@/features/host/form';
import { writeLocalCopy, readLocalCopy } from '@/features/host/data';
import { MemberScreen } from '@/features/members/MemberScreen';
import { ClubsView } from '@/features/predictions/ClubsView';
import { NewRecapScreen } from '@/features/recaps/NewRecapScreen';
import { RecapScreen } from '@/features/recaps/RecapScreen';
import { RecapsSection } from '@/features/recaps/RecapsSection';
import { TripScreen } from '@/features/travel/TripScreen';
import { ConfirmProvider, Sheet } from '@/ui';

/** Every answer the server gives in a test, by its address in the client; anything else is empty. */
let mockAnswers: Record<string, unknown> = {};
const mockCalls = jest.fn();
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('@/core/api', () => {
  const area = (name: string) => new Proxy({}, { get: (_, key) => typeof key !== 'string' ? undefined : async (...args: unknown[]) => { mockCalls(`${name}.${key}`, ...args); const a = mockAnswers[`${name}.${key}`]; return typeof a === 'function' ? a(...args) : a ?? { items: [] }; } });
  return {
    api: new Proxy({}, { get: (_, key) => (typeof key !== 'string' ? undefined : key === 'site' ? async () => ({ settings: { contact: { numbers: [] }, whatsapp: {} } }) : area(key)) }),
    client: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: jest.fn(async () => ({})) },
  };
});
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { id: 'me', name: 'Sample Guest', email: 'sample@example.test', phone: '' }, refresh: jest.fn() }) }));
const mockPush = jest.fn();
const mockDispatch = jest.fn();
const mockGuard: { on: boolean; ask: (e: unknown) => void } = { on: false, ask: () => undefined };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const router = { push: (...a: unknown[]) => mockPush(...a), navigate: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useLocalSearchParams: () => ({}), useNavigation: () => ({ dispatch: mockDispatch }), usePreventRemove: (on: boolean, ask: (e: unknown) => void) => { mockGuard.on = on; mockGuard.ask = ask; }, useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
const mockBrowser = jest.fn(async (..._: unknown[]) => ({}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...a: unknown[]) => mockBrowser(...a) }));

let client: QueryClient;
async function show(node: ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await render(<GestureHandlerRootView><QueryClientProvider client={client}><ConfirmProvider>{node}</ConfirmProvider></QueryClientProvider></GestureHandlerRootView>);
}

beforeAll(() => initI18n('en'));
beforeEach(() => {
  setStoreForTests(memoryStore());
  jest.clearAllMocks();
  mockAnswers = { 'saved.ids': [] };
  mockGet.mockResolvedValue({ items: [] });
  mockPost.mockResolvedValue({});
});
afterEach(() => { client.clear(); setStoreForTests(null); jest.restoreAllMocks(); });

const person = (id: string, name: string) => ({ id, name, username: name.toLowerCase(), avatarUrl: null, city: null });

const down = async (): Promise<never> => { throw new ApiError(500, 'server_error', 'The server had a problem.'); };
/** Nothing for a slow first answer, then the real one: a failed load that is tried again. */
const failsOnce = (answer: unknown) => { let n = 0; return async () => (n++ ? answer : down()); };

describe('Explore', () => {
  const card = { type: 'EVENT', id: 'e1', slug: 'fair', title: 'Book fair', href: '/events/fair', image: null, summary: null, category: 'Fair', chip: 'fair', city: 'Arusha', country: 'Tanzania', where: 'Arusha', startsAt: null, endsAt: null, timezone: null, count: 3, countLabel: null, free: true, price: null, badges: [] };
  beforeEach(() => {
    mockGet.mockResolvedValue({ featured: [], open: [], closingSoon: [], upcoming: [], completed: [], categories: [], total: 0 });
    mockAnswers['explore.countries'] = [{ code: 'TZ', name: 'Tanzania' }];
    mockAnswers['recaps.list'] = { items: [], hasMore: false, next: null };
    mockAnswers['explore.list'] = { total: 1, all: 1, page: 1, hasMore: false, chips: [{ key: 'fair', label: 'Fair', count: 1 }], cities: [{ name: 'Arusha', count: 1 }], items: [card] };
    mockAnswers['chats.groups'] = { items: [] };
  });

  it('P1-30: Voting offers only what it can use', async () => {
    await show(<ExploreScreen />);
    await fireEvent.press(await screen.findByTestId('explore-tab-events'));
    await fireEvent.press(screen.getByTestId('explore-search-filters'));
    expect(await screen.findByTestId('filters-date')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('filters-show')).getByText('Voting'));
    expect(screen.queryByTestId('filters-date')).toBeNull();
    expect(screen.queryByTestId('filters-category')).toBeNull();
    expect(screen.getByTestId('explore-country')).toBeTruthy();
  });

  it('P1-31: the list is called by what it shows once its row is left', async () => {
    await show(<ExploreList start={{ tab: 'activities', show: 'upcoming', title: 'Around you' }} country="TZ" onCountry={jest.fn()} onClose={jest.fn()} />);
    expect(await screen.findByRole('header', { name: 'Around you' })).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('explore-active-show'));
    expect(await screen.findByRole('header', { name: 'Activities' })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Around you' })).toBeNull();
  });

  it('P1-32: only one Communities row offers "View all" of everything', async () => {
    await show(<ExploreScreen />);
    await fireEvent.press(await screen.findByTestId('explore-tab-communities'));
    await screen.findByTestId('row-popular');
    expect(screen.queryByTestId('row-popular-all')).toBeNull();
  });

  it('P1-56: "Find a community" opens Explore on Communities', async () => {
    mockGet.mockImplementation(async (path: string) => (path === '/community/my-experiences' ? { communities: [], activities: [], events: [] } : { items: [], cards: [], featured: [], open: [], closingSoon: [], upcoming: [], completed: [], categories: [], total: 0 }));
    let open: (() => void) | undefined;
    function Cards() {
      open = useAccountCards(null).cards.find((c) => c.key === 'communities')?.onPress;
      return null;
    }
    await show(<Cards />);
    await waitFor(() => { mockPush.mockClear(); open!(); expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/', params: expect.objectContaining({ tab: 'communities' }) })); });
    await show(<ExploreScreen {...{ open: 'communities', asked: '1' }} />);
    await waitFor(() => expect(screen.getByTestId('explore-tab-communities').props.accessibilityState?.selected).toBe(true));
  });
});

it('P1-29: All places has a way back to the rows', async () => {
  const place = { id: 'p1', slug: 'p1', name: 'Place p1', image: null, category: { name: 'Restaurant', section: 'FOOD' }, city: { name: 'Arusha' }, sponsored: true, visitedAt: null };
  mockAnswers['experiences.showcase'] = { featured: [place], visits: [], videos: [] };
  mockAnswers['experiences.places'] = { items: [place], total: 1, page: 1, hasMore: false };
  mockAnswers['explore.countries'] = [];
  await show(<ExperiencesScreen />);
  await fireEvent.press(await screen.findByTestId('xp-all'));
  await screen.findByTestId('xp-list');
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(await screen.findByTestId('xp-rows')).toBeTruthy();
});

describe('recaps', () => {
  const author = person('u2', 'Neema');
  const recap = { id: 'r1', caption: 'A good run', author, activity: { id: 'a1', slug: 'run', title: 'Morning run' }, media: [], reactions: {}, mine: [], comments: 1, attended: false, canDelete: false, canReport: true, createdAt: '2026-12-30T09:00:00Z' };
  const comment = { id: 'c1', body: 'Well done', author, canDelete: true, canReport: false, createdAt: '2026-12-30T10:00:00Z' };

  it('P1-38: a comment is removed only after a question', async () => {
    mockAnswers['recaps.get'] = recap;
    mockAnswers['recaps.comments'] = [comment];
    await show(<RecapScreen id="r1" />);
    await fireEvent.press(await screen.findByText('Remove'));
    expect(mockCalls).not.toHaveBeenCalledWith('recaps.removeComment', 'r1', 'c1');
    expect(await screen.findByText('Remove this comment?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ask-0'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('recaps.removeComment', 'r1', 'c1'));
  });

  it('P1-34: comments and recaps that failed to load can be tried again', async () => {
    mockAnswers['recaps.get'] = recap;
    mockAnswers['recaps.comments'] = failsOnce([comment]);
    await show(<RecapScreen id="r1" />);
    await fireEvent.press(await screen.findByTestId('recap-comments-retry'));
    expect(await screen.findByText(/Well done/)).toBeTruthy();
    mockAnswers['recaps.list'] = failsOnce({ items: [], hasMore: false, next: null });
    await show(<RecapsSection filter={{ activity: 'run' } as never} title="Recaps" empty="None yet" />);
    await fireEvent.press(await screen.findByTestId('recaps-retry'));
    expect(await screen.findByText('None yet')).toBeTruthy();
  });

  it('P1-36: a recap that failed to load can be tried again', async () => {
    mockAnswers['recaps.get'] = failsOnce(recap);
    mockAnswers['recaps.comments'] = [];
    await show(<RecapScreen id="r1" />);
    await fireEvent.press(await screen.findByTestId('recap-retry'));
    expect(await screen.findByText('A good run')).toBeTruthy();
  });

  it('P1-39: leaving a recap with words in it asks first; an empty one does not', async () => {
    mockAnswers['recaps.eligibility'] = { canPost: true, media: true };
    await show(<NewRecapScreen activityId="a1" />);
    const words = await screen.findByLabelText('How was it?');
    expect(mockGuard.on).toBe(false);
    await fireEvent.changeText(words, 'So much fun');
    expect(mockGuard.on).toBe(true);
    await act(async () => mockGuard.ask({ data: { action: { type: 'GO_BACK' } } }));
    expect(mockDispatch).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('ask-0'));
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  });
});

describe('members and communities', () => {
  const cardOf = { ...person('u2', 'Neema'), country: null, headline: null, bio: null, coverImage: null, interests: [], languages: [], communities: [], activities: [], badges: [] };
  const rel = { following: false, followsYou: false, friend: true, friendRequest: null, blocked: false, canMessage: true, conversation: null };

  it('P1-35, P1-36: a profile, and what can be done with it, can be tried again', async () => {
    mockAnswers['members.card'] = failsOnce(cardOf);
    mockAnswers['members.relationship'] = failsOnce(rel);
    await show(<MemberScreen username="neema" />);
    await fireEvent.press(await screen.findByTestId('member-retry'));
    await fireEvent.press(await screen.findByTestId('member-rel-retry'));
    expect(await screen.findByTestId('member-friend')).toBeTruthy();
  });

  it('P1-36, P1-40: Manage can be tried again, and opens a member who has no username', async () => {
    mockAnswers['communities.get'] = failsOnce({ community: { id: 'c1', slug: 'run', name: 'Runners', members: 2 }, viewer: { isMember: true, status: 'ACTIVE', role: 'OWNER', isStaff: false, canManage: true } });
    mockAnswers['communities.members'] = { items: [{ userId: 'u9', name: 'Sample Member', username: null, avatarUrl: null, role: 'MEMBER', status: 'ACTIVE' }] };
    mockAnswers['communities.requests'] = { items: [] };
    await show(<ManageCommunityScreen slug="run" />);
    await fireEvent.press(await screen.findByTestId('manage-retry'));
    await fireEvent.press(await screen.findByLabelText('Sample Member'));
    expect(mockPush).toHaveBeenCalledWith('/members/u9');
  });
});

it('P1-37: "Going" on a session asks before giving up the place', async () => {
  const s = { id: 's1', startsAt: '2099-01-10T06:00:00Z', endsAt: null, meetingPoint: null, route: null, registered: 3, capacity: null, spacesLeft: null, status: 'SCHEDULED', mine: true, isRegistered: true, viewerRegistered: true };
  mockGet.mockResolvedValue({ timezone: 'Africa/Dar_es_Salaam', upcoming: [s], past: [] });
  await show(<Sessions slug="run" locale="en" />);
  await fireEvent.press(await screen.findByText('Going'));
  expect(mockPost).not.toHaveBeenCalled();
  await fireEvent.press(await screen.findByText('Give up my place'));
  await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/community/sessions/s1/cancel', {}));
});

it('P1-41: the unsaved copy on the phone is deleted only after a question', async () => {
  writeLocalCopy({ f: { ...EMPTY, optionKey: 'meetup', title: 'Sample meetup' }, draftId: null, savedAt: Date.now() });
  mockGet.mockImplementation(async (path: string) => (path === '/host/builder/config' ? { options: [], context: {}, destinations: [] } : { items: [] }));
  await show(<HostHomeScreen />);
  await fireEvent.press(await screen.findByTestId('host-local-delete'));
  expect(readLocalCopy()).toBeTruthy();
  await fireEvent.press(await screen.findByTestId('ask-0'));
  expect(readLocalCopy()).toBeNull();
});

it('P1-44: leagues that failed to load are not "no leagues"', async () => {
  mockAnswers['sports.leagues'] = failsOnce({ available: true, items: [] });
  await show(<ClubsView tab="leagues" q="" onTab={jest.fn()} />);
  const retry = await screen.findByTestId('clubs-leagues-retry');
  expect(screen.queryByText('No leagues to show yet.')).toBeNull();
  await fireEvent.press(retry);
  expect(await screen.findByText('No leagues to show yet.')).toBeTruthy();
});

it.each([[5, true, 'Join Trip', false], [5, false, 'Applications closed', true], [0, false, 'Full', true]])('P1-46: with %s seats and open=%s the button says "%s"', async (seatsLeft, bookable, words, off) => {
  mockAnswers['travel.trip'] = {
    id: 't1', slug: 'sample-trip', title: 'Sample trip', subtitle: null, destinationLabel: 'Arusha', summary: 'Short.', description: 'Short.', heroImage: null, galleryItems: [], videoUrl: null, itinerary: [], includes: [], excludes: [], toConfirm: [], requirements: null, cancellationPolicy: null,
    departures: [{ id: 'd1', startDate: '2099-03-01', endDate: '2099-03-04', seatsLeft, bookable }], durationDays: 3, durationNights: 2, departureCity: 'Arusha', meetingPoint: null, minParticipants: null, maxParticipants: null, accommodation: null, transport: null,
    currency: 'USD', basePrice: 25000, priceTiers: [], depositAmount: null, paymentInstructions: null, stage: 'REGISTRATION_OPEN', isPast: false,
  };
  await show(<TripScreen slug="sample-trip" />);
  const button = await screen.findByTestId('trip-join');
  expect(within(button).getByText(words)).toBeTruthy();
  await fireEvent.press(button);
  expect(mockPush).toHaveBeenCalledTimes(off ? 0 : 1);
});

it('P1-49: a notice opens its own tab or page', () => {
  expect(notificationTarget('/account/gaming?tab=guilds')).toEqual({ kind: 'app', route: '/gaming/me?tab=guilds' });
  expect(notificationTarget('/account/gaming?tab=nonsense')).toEqual({ kind: 'app', route: '/gaming/me' });
  expect(notificationTarget('/experiences/communities/runners#manage')).toEqual({ kind: 'app', route: '/communities/runners/manage' });
  expect(notificationTarget('/experiences/communities/runners?requests=1')).toEqual({ kind: 'app', route: '/communities/runners/manage' });
  expect(notificationTarget('/experiences/communities/runners')).toEqual({ kind: 'app', route: '/communities/runners' });
});

it('P1-50: a privacy switch is shown only once its real value is known', async () => {
  mockAnswers['settings.privacy'] = failsOnce({ readReceipts: true, friendLocation: false });
  await show(<PrivacyScreen />);
  const retry = await screen.findByTestId('privacy-switches-retry');
  expect(screen.queryByTestId('privacy-switch-readReceipts')).toBeNull();
  await fireEvent.press(retry);
  expect((await screen.findByTestId('privacy-switch-readReceipts')).props.accessibilityState?.checked ?? screen.getByTestId('privacy-switch-readReceipts').props.value).toBe(true);
});

it('P1-54: My gaming can be pulled to reload', async () => {
  mockGet.mockResolvedValue({ items: [], cards: [], games: [] });
  await show(<MyGamingScreen tab="cards" />);
  await screen.findByTestId('gaming-me');
  const before = mockGet.mock.calls.length;
  await waitFor(() => expect(before).toBeGreaterThan(0));
  const find = (n: any): any => (!n || typeof n === 'string' ? null : n.type === 'RCTRefreshControl' ? n : (n.children ?? []).map(find).find(Boolean));
  const tree = screen.toJSON();
  expect((Array.isArray(tree) ? tree : [tree]).map(find).find(Boolean)).toBeTruthy();
});

it('P1-55: friends to invite can be tried again', async () => {
  const cup = { id: 't1', slug: 'cup', title: 'Sample cup', kind: 'TOURNAMENT', format: 'SOLO', teamSize: 1, startsAt: null, timezone: 'Africa/Dar_es_Salaam', server: null, venue: null, coverImage: null, slots: null, slotsLeft: null, registrationOpen: false, status: 'OPEN', results: null, game: null, description: null, summary: null, registrationDeadline: null, region: null, entryRequirements: null, rules: null, disputeProcedure: null, minAge: null, organiserName: 'Sample', bracket: [] };
  let tries = 0;
  mockGet.mockImplementation(async (path: string) => {
    if (path.includes('friends')) return tries++ ? { friends: [] } : down();
    if (path.includes('fixtures')) return { matches: [], stages: [], table: [], groups: [], entrants: [], standings: [], canManage: false };
    if (path.includes('cup')) return { tournament: cup, lineup: [], viewer: null };
    return { items: [], cards: [], games: [], entries: [] };
  });
  await show(<TournamentScreen slug="cup" />);
  await fireEvent.press(await screen.findByText('Invite friends'));
  await fireEvent.press(await screen.findByTestId('tournament-friends-retry'));
  await waitFor(() => expect(screen.queryByTestId('tournament-friends-retry')).toBeNull());
  expect(tries).toBe(2);
});

describe('P1-62: the handle on a sheet', () => {
  const pull = async (y: number, speed: number) => {
    await act(async () => fireGestureHandler(getByGestureTestId('sample-pull') as never, [{ state: State.BEGAN, translationY: 0 }, { state: State.ACTIVE, translationY: y / 2 }, { translationY: y }, { state: State.END, translationY: y, velocityY: speed }] as never));
  };
  it('pulled down it closes; a small pull does not', async () => {
    const onClose = jest.fn();
    await show(<Sheet visible onClose={onClose} title="Sample" testID="sample"><Text>Inside</Text></Sheet>);
    await pull(30, 0);
    expect(onClose).not.toHaveBeenCalled();
    await pull(200, 100);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
