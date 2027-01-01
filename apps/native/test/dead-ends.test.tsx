/* Buttons, cards and links that led nowhere, to the wrong place, or said nothing when they failed. */
import { ApiError } from '@enhakkore/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initI18n } from '@/core/i18n';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { ManageListingScreen } from '@/features/account/ManageListingScreen';
import { MyTripsScreen, RequestsScreen } from '@/features/bookings/BookingScreens';
import { InboxScreen } from '@/features/chats/InboxScreen';
import { CommunityScreen } from '@/features/communities/CommunityScreen';
import { ExperiencesScreen } from '@/features/experiences/ExperiencesScreen';
import { PlaceScreen } from '@/features/experiences/PlaceScreen';
import { ThreadScreen } from '@/features/chats/ThreadScreen';
import { ExploreScreen } from '@/features/explore/ExploreScreen';
import { MatchScreen } from '@/features/gaming/MatchScreens';
import { ActivityScreen } from '@/features/happenings/ActivityScreen';
import { HostHomeScreen } from '@/features/host/HostHomeScreen';
import { FriendsScreen } from '@/features/members/FriendsScreen';
import { MemberScreen } from '@/features/members/MemberScreen';
import { SuggestScreen } from '@/features/suggest/SuggestScreen';
import { PrivateTripScreen } from '@/features/travel/PrivateTripScreen';
import { ConfirmProvider } from '@/ui';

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
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const router = { push: (...a: unknown[]) => mockPush(...a), navigate: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useLocalSearchParams: () => ({}), useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
const mockBrowser = jest.fn(async (..._: unknown[]) => ({}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: (...a: unknown[]) => mockBrowser(...a) }));

let client: QueryClient;
async function show(node: ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await render(<GestureHandlerRootView><QueryClientProvider client={client}><ConfirmProvider>{node}</ConfirmProvider></QueryClientProvider></GestureHandlerRootView>);
}
/** Presses the last button of the phone's own question, the one that says yes. */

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

describe('chats', () => {
  it('a trip’s group chat is listed with activities and events, and opens', async () => {
    mockAnswers['chats.tripGroups'] = { items: [{ id: 'c9', title: 'Arusha weekend', heroImage: null, unreadCount: 2, lastMessage: { body: 'Bus at six', createdAt: '2026-12-20T09:00:00Z', kind: 'TEXT', author: { id: '', name: 'Asha' } }, departure: { startDate: '2027-01-10' } }] };
    await show(<InboxScreen />);
    await fireEvent.press(await screen.findByTestId('chats-tab-activities'));
    await fireEvent.press(await screen.findByTestId('chat-row-t-c9'));
    expect(mockPush).toHaveBeenCalledWith('/chats/trip/c9');
  });

  it('trip chats that fail to load never hide the other tabs behind an error', async () => {
    mockAnswers['chats.tripGroups'] = () => { throw new ApiError(500, 'server', 'Trips broke.'); };
    await show(<InboxScreen />);
    await fireEvent.press(await screen.findByTestId('chats-tab-groups'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('chats.tripGroups'));
    expect(screen.queryByText('Trips broke.')).toBeNull();
    await fireEvent.press(screen.getByTestId('chats-tab-activities'));
    expect(await screen.findByText('Trips broke.')).toBeTruthy();
  });

  it('a message in a trip chat is sent to that trip’s chat', async () => {
    mockAnswers['chats.tripGroup'] = { id: 'c9', title: 'Arusha weekend', tripSlug: 'arusha-weekend', departure: null, heroImage: null, memberCount: 2, members: [], readOnly: false, canPost: true };
    mockAnswers['chats.tripHistory'] = { items: [{ id: 'm1', kind: 'TEXT', body: 'Bus at six', attachments: [], pinned: false, createdAt: '2026-12-20T09:00:00Z', author: { id: 'u2', name: 'Asha', avatarUrl: null, isOrganizer: false } }], hasMore: false };
    mockAnswers['chats.sendTrip'] = (_id: string, input: { body: string }) => ({ id: 'm2', kind: 'TEXT', body: input.body, attachments: [], pinned: false, createdAt: '2026-12-20T09:01:00Z', author: { id: 'me', name: 'Me', avatarUrl: null, isOrganizer: false } });
    await show(<ThreadScreen kind={'trip' as never} id="c9" />);
    expect(await screen.findByText('Bus at six')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'I will be there');
    await fireEvent.press(screen.getByTestId('chat-send'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('chats.sendTrip', 'c9', expect.objectContaining({ body: 'I will be there' })));
    expect(mockCalls).not.toHaveBeenCalledWith('chats.sendGroup', expect.anything(), expect.anything());
  });
});

describe('friends', () => {
  const friends = { friends: [{ id: 'k1', member: person('u2', 'Neema'), distance: null }], incoming: [], outgoing: [] };

  it('a friend can be removed from the list, after a question', async () => {
    mockAnswers['members.friends'] = friends;
    mockAnswers['members.follows'] = { following: [], followers: [] };
    await show(<FriendsScreen />);
    await fireEvent.press(await screen.findByTestId('friends-remove-k1'));
    expect(mockCalls).not.toHaveBeenCalledWith('members.removeFriend', 'k1');
    await fireEvent.press(await screen.findByText('Remove friend'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('members.removeFriend', 'k1'));
  });

  it('and from their profile', async () => {
    mockAnswers['members.friends'] = friends;
    mockAnswers['members.card'] = { ...person('u2', 'Neema'), country: null, headline: null, bio: null, coverImage: null, interests: [], languages: [], communities: [], activities: [], badges: [] };
    mockAnswers['members.relationship'] = { following: false, followsYou: false, friend: true, friendRequest: null, blocked: false, canMessage: true, conversation: null };
    await show(<MemberScreen username="neema" />);
    await fireEvent.press(await screen.findByTestId('member-friend'));
    await fireEvent.press(await screen.findByText('Remove friend'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('members.removeFriend', 'k1'));
  });
});

describe('requests that can be taken back', () => {
  // The page's other parts (dates, chat, recaps) have nothing to show here.
  beforeEach(() => mockGet.mockRejectedValue(new ApiError(404, 'not_found', 'Not found.')));

  const activity = (requestStatus: string) => ({ activity: { id: 'a1', slug: 'walk', title: 'Morning walk', summary: null, description: null, coverImage: null, status: 'PUBLISHED', startsAt: '2099-01-01T06:00:00Z', endsAt: null, joinMode: 'APPROVAL', capacity: 10 }, approvedCount: 1, viewer: { requestStatus, isOrganiser: false, onlineDetails: null } });

  it.each([['REQUESTED', 'Cancel your request to join?'], ['WAITLIST', 'Leave the waiting list?']])('an activity: %s', async (state, question) => {
    mockAnswers['activities.get'] = activity(state);
    await show(<ActivityScreen slug="walk" />);
    await fireEvent.press(await screen.findByTestId('activity-withdraw'));
    expect(await screen.findByText(question)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ask-0'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('activities.leave', 'walk'));
  });

  it('"You are going" shows only once the server says so; a refusal leaves Join', async () => {
    mockAnswers['activities.get'] = activity('NONE');
    let refuse: (e: Error) => void = () => undefined;
    mockAnswers['activities.join'] = () => new Promise((_, reject) => { refuse = reject; });
    await show(<ActivityScreen slug="walk" />);
    await fireEvent.press(await screen.findByTestId('activity-join'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('activities.join', 'walk'));
    expect(screen.queryByText("You're going")).toBeNull();
    await act(async () => refuse(new ApiError(409, 'closed', 'Joining is closed.')));
    expect(await screen.findByText('Joining is closed.')).toBeTruthy();
    expect(screen.queryByText("You're going")).toBeNull();
    mockAnswers['activities.join'] = () => { mockAnswers['activities.get'] = activity('APPROVED'); return { status: 'APPROVED' }; };
    await fireEvent.press(screen.getByTestId('activity-join'));
    expect(await screen.findByText("You're going")).toBeTruthy();
  });

  it('a community', async () => {
    mockAnswers['communities.get'] = { community: { id: 'c1', slug: 'runners', name: 'Runners', kind: 'COMMUNITY', image: null, logo: null, description: null, rules: null, chatEnabled: true, scope: 'CITY', accessType: 'REQUEST', groups: 0, members: 4 }, parent: null, club: null, groups: [], announcements: [], team: [], activities: [], viewer: { isMember: false, status: 'PENDING', role: null, inParent: false, canManage: false, canModerate: false, isStaff: false } };
    await show(<CommunityScreen slug="runners" />);
    await fireEvent.press(await screen.findByTestId('community-withdraw'));
    expect(await screen.findByText('Cancel your request to join?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ask-0'));
    await waitFor(() => expect(mockCalls).toHaveBeenCalledWith('communities.leave', 'runners'));
  });
});

describe('a community’s groups and members each say what is true', () => {
  const community = (groups: unknown[]) => ({ community: { id: 'c1', slug: 'runners', name: 'Runners', kind: 'COMMUNITY', image: null, logo: null, description: null, rules: null, chatEnabled: true, scope: 'CITY', accessType: 'PUBLIC', groups: groups.length, members: 4 }, parent: null, club: null, groups, announcements: [], team: [], activities: [], viewer: { isMember: true, status: 'ACTIVE', role: 'MEMBER', inParent: false, canManage: false, canModerate: false, isStaff: false } });
  const group = { id: 'g1', slug: 'dawn', name: 'Dawn runners', href: '/experiences/communities/dawn', logo: null, image: null, official: false, summary: null, institution: null, members: 3, accessType: 'PUBLIC', mine: false, scope: 'CITY' };
  beforeEach(() => mockGet.mockRejectedValue(new ApiError(404, 'not_found', 'Not found.')));

  it('no groups yet: says so, with nothing to search', async () => {
    mockAnswers['communities.get'] = community([]);
    await show(<CommunityScreen slug="runners" />);
    expect(await screen.findByTestId('community-groups-none')).toHaveTextContent(/No groups yet/);
    expect(screen.queryByTestId('community-groups-search')).toBeNull();
  });

  it('no group with that name: repeats the words and clears them', async () => {
    mockAnswers['communities.get'] = community([group]);
    await show(<CommunityScreen slug="runners" />);
    await fireEvent.changeText(await screen.findByTestId('community-groups-search'), 'chess');
    expect(screen.getByTestId('community-groups-no-match')).toHaveTextContent(/No group matches “chess”/);
    await fireEvent.press(screen.getByText('Clear'));
    expect(screen.getByText('Dawn runners')).toBeTruthy();
  });

  it('members that could not load offer another try, then a search that finds nobody says so', async () => {
    mockAnswers['communities.get'] = community([group]);
    mockAnswers['communities.people'] = () => { throw new ApiError(500, 'server', 'Members broke.'); };
    await show(<CommunityScreen slug="runners" />);
    await fireEvent.press(await screen.findByTestId('community-tab-members'));
    expect(await screen.findByTestId('community-members-error')).toHaveTextContent(/Members could not load/);
    mockAnswers['communities.people'] = { items: [{ id: 'u2', name: 'Asha', username: 'asha', avatarUrl: null, role: 'MEMBER', city: null }] };
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Asha')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('community-members-search'), 'zed');
    expect(screen.getByTestId('community-members-no-match')).toHaveTextContent(/No member matches “zed”/);
  });
});

describe('Explore', () => {
  const card = { type: 'ACTIVITY', id: 'a1', slug: 'run', title: 'Morning run', href: '/activities/run', image: null, summary: null, category: 'Running', chip: 'fitness', city: 'Arusha', country: 'Tanzania', where: 'Arusha', startsAt: null, recurring: false, count: 3, countLabel: 'going', capacity: null, host: 'Amani', registration: 'OPEN', official: false, global: false };
  const answers = () => {
    mockGet.mockResolvedValue({ featured: [], open: [], closingSoon: [], upcoming: [], completed: [], categories: [], total: 0 });
    mockAnswers['explore.countries'] = [{ code: 'TZ', name: 'Tanzania' }];
    mockAnswers['saved.ids'] = [];
    mockAnswers['recaps.list'] = { items: [], hasMore: false, next: null };
    mockAnswers['explore.list'] = { total: 1, all: 1, page: 1, hasMore: false, chips: [], cities: [{ name: 'Arusha', count: 1 }], items: [card] };
    mockAnswers['chats.groups'] = { items: [{ id: 'g1', subjectType: 'COMMUNITY', subjectId: 'c1', category: 'COMMUNITY', section: null, gaming: false, image: null, archived: false, title: 'Arusha Runners', href: '/experiences/communities/arusha-runners', unreadCount: 0, lastMessage: null }] };
  };

  it('"View all" beside your communities lists your communities, not Chats', async () => {
    answers();
    await show(<ExploreScreen />);
    await fireEvent.press(await screen.findByTestId('explore-tab-communities'));
    await fireEvent.press(await screen.findByTestId('row-yours-all'));
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('your-community-c1'));
    expect(mockPush).toHaveBeenCalledWith('/communities/arusha-runners');
    await fireEvent.press(screen.getByTestId('your-communities-close'));
    expect(screen.queryByTestId('your-communities')).toBeNull();
  });

  it('filters chosen while searching show their results without any words typed', async () => {
    answers();
    await show(<ExploreScreen />);
    await fireEvent.press(await screen.findByTestId('explore-search-button'));
    await screen.findByTestId('explore-suggestions');
    await fireEvent.press(screen.getByTestId('explore-filters'));
    await fireEvent.press(await within(await screen.findByTestId('filters-city')).findByText(/^Arusha/));
    await fireEvent.press(screen.getByTestId('filters-apply'));
    await waitFor(() => expect(screen.queryByTestId('explore-suggestions')).toBeNull());
    // The list opens before its answer arrives; on a busy machine the cards come a moment later.
    expect(await within(screen.getByTestId('explore-list')).findByText('Morning run')).toBeTruthy();
  });
});

describe('Experiences', () => {
  const place = (id: string) => ({ id, slug: id, name: `Place ${id}`, image: null, category: { name: 'Restaurant', section: 'FOOD' }, city: { name: 'Arusha' }, sponsored: true, visitedAt: null });

  it('the featured row offers no "View all" that would open every place', async () => {
    mockAnswers['experiences.showcase'] = { featured: [place('p1')], visits: [], videos: [] };
    mockAnswers['experiences.places'] = { items: [place('p1')], total: 1, page: 1, hasMore: false };
    mockAnswers['explore.countries'] = [];
    mockAnswers['saved.ids'] = [];
    await show(<ExperiencesScreen />);
    await screen.findByTestId('xp-featured');
    expect(screen.queryByTestId('xp-featured-all')).toBeNull();
  });

  it('a place’s website saved as http opens, over https', async () => {
    mockAnswers['experiences.place'] = { place: { ...place('p1'), website: 'http://kahawa.example/menu', socials: [], gallery: [] }, videos: [], reviews: [], deals: [], related: [] };
    mockAnswers['saved.ids'] = [];
    await show(<PlaceScreen slug="p1" />);
    await fireEvent.press(await screen.findByTestId('place-website'));
    await waitFor(() => expect(mockBrowser).toHaveBeenCalled());
    expect(mockBrowser.mock.calls[0]![0]).toBe('https://kahawa.example/menu');
  });
});

describe('bookings', () => {
  it('a request card with nothing to open is not a button', async () => {
    mockAnswers['bookings.requests'] = { counts: { pending: 1, accepted: 0, declined: 0 }, items: [{ id: 'q1', kind: 'HOTEL', kindLabel: 'Hotel', title: 'Kilima Hotel', image: null, location: null, requestedStart: null, requestedEnd: null, people: null, submittedAt: '2026-12-01T00:00:00Z', state: 'PENDING', stateLabel: 'Waiting', decisionReason: null, href: '/account/requests', result: null }] };
    await show(<RequestsScreen />);
    await screen.findByText('Kilima Hotel');
    expect(screen.queryByTestId('request-q1')).toBeNull();
  });

  it('a trip card still opens the trip', async () => {
    mockAnswers['bookings.trips'] = { items: [{ reference: 'B1', title: 'Arusha weekend', image: null, destination: 'Arusha', startDate: '2099-01-01', endDate: '2099-01-03', travellers: 1, status: 'CONFIRMED', statusLabel: 'Confirmed', phase: 'UPCOMING', tripHref: '/travel/arusha-weekend', href: '/account/bookings/B1', moneyBack: null, currency: 'TZS', outstanding: 0 }] };
    await show(<MyTripsScreen />);
    await fireEvent.press(await screen.findByTestId('trip-B1'));
    expect(mockPush).toHaveBeenCalledWith('/travel/arusha-weekend');
  });
});

describe('private trips', () => {
  const fill = async (month: string) => {
    await show(<PrivateTripScreen destination="Serengeti" />);
    await fireEvent.press(screen.getByText(month));
    await fireEvent.press(screen.getByTestId('private-trip-send'));
    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    return mockPost.mock.calls[0]![1] as { startDate: string; details: Record<string, string> };
  };

  it('a month chosen without a day reaches the team', async () => {
    const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
    const chip = next.toLocaleDateString('en-GB', { month: 'short', year: next.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' });
    mockPost.mockResolvedValue({ reference: 'ENQ-1' });
    const body = await fill(chip);
    expect(body.startDate).toBe('');
    expect(body.details['Preferred month']).toBe(next.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
  });
});

describe('hosting', () => {
  const mine = (status: string) => ({ type: 'EVENT', id: 'e1', slug: 'gala', title: 'Gala night', status, visibility: 'PUBLIC', startsAt: null, image: null, kind: null, url: '/events/gala' });

  it.each([['PENDING_REVIEW', '/account/hosting/event/e1'], ['REJECTED', '/account/hosting/event/e1'], ['PUBLISHED', '/events/gala']])('an event that is %s opens %s', async (status, path) => {
    mockGet.mockImplementation(async (url: string) => (url.endsWith('/config') ? { options: [] } : { items: url.endsWith('/mine') ? [mine(status)] : [] }));
    await show(<HostHomeScreen />);
    await fireEvent.press(await screen.findByTestId('host-mine-gala'));
    expect(mockPush).toHaveBeenCalledWith(path);
  });

  it('a refused announcement is said inside the open sheet, and the words stay', async () => {
    mockGet.mockResolvedValue({ activity: { id: 'a1', slug: 'walk', title: 'Morning walk', status: 'PUBLISHED', scheduleType: 'ONE_TIME', recurrence: null, startsAt: '2099-01-01T06:00:00Z', endsAt: null, meetingPoint: null, capacity: null, spotsTaken: 0, verification: 'NONE', description: '', summary: null, reviewNotes: null }, sessions: [], participants: [] });
    mockPost.mockRejectedValue(new ApiError(429, 'too_many', 'You sent three announcements today. Try again tomorrow.'));
    await show(<ManageListingScreen kind="activity" id="a1" />);
    await fireEvent.press(await screen.findByTestId('tile-announce'));
    await fireEvent.changeText(screen.getByTestId('announce-text'), 'We start at seven');
    await fireEvent.press(screen.getByText('Send'));
    const sheet = within(screen.getByTestId('manage-announce-sheet'));
    expect(await sheet.findByText(/three announcements today/)).toBeTruthy();
    expect(sheet.getByTestId('announce-text').props.value).toBe('We start at seven');
  });
});

describe('suggesting a community that exists', () => {
  it('opens the one that is there', async () => {
    mockPost.mockRejectedValue(new ApiError(409, 'community_exists', '“Arusha Runners” already exists. Join it instead.', undefined, { slug: 'arusha-runners' }));
    await show(<SuggestScreen section="SPORTS" interest="Running" />);
    await fireEvent.changeText(screen.getByTestId('suggest-name'), 'Arusha Runners');
    await fireEvent.changeText(screen.getByTestId('suggest-reason'), 'There are many of us here.');
    await fireEvent.press(screen.getByTestId('suggest-send'));
    await fireEvent.press(await screen.findByTestId('suggest-find'));
    expect(mockPush).toHaveBeenCalledWith('/communities/arusha-runners');
  });
});

describe('gaming', () => {
  it('a match that did not load says why and can be tried again; only a missing one says "not found"', async () => {
    mockGet.mockRejectedValue(new ApiError(500, 'server', 'Something went wrong.'));
    await show(<MatchScreen id="m1" />);
    expect(await screen.findByText('Try again')).toBeTruthy();
    expect(screen.queryByText(/was not found/)).toBeNull();
    client.clear();
    await screen.unmount();
    mockGet.mockRejectedValue(new ApiError(404, 'not_found', 'Not found.'));
    await show(<MatchScreen id="m1" />);
    expect(await screen.findByText(/was not found/)).toBeTruthy();
  });

  it('a gaming invitation opens, and accepting it goes to its chat', async () => {
    const { GameInviteScreen } = require('@/features/gaming/InviteScreen');
    mockGet.mockResolvedValue({ id: 'i1', kind: 'NEARBY', game: 'EA FC 26', platform: 'PlayStation', playStyle: null, message: 'Two more needed', meetingArea: 'Kijitonyama', slotsNeeded: 2, slotsRemaining: 1, expiresAt: '2099-01-01T06:00:00Z', status: 'OPEN', requester: { id: 'u5', name: 'juma', avatarUrl: null }, isRequester: false, myResponse: null, accepted: [], conversationId: null });
    mockPost.mockResolvedValue({ accepted: true, conversationId: 'c7' });
    await show(<GameInviteScreen id="i1" />);
    expect(await screen.findByText('juma is looking for players')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('gaming-invite-accept'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chats/group/c7'));
    expect(mockPost).toHaveBeenCalledWith('/gaming/invites/i1/accept', {});
  });
});
