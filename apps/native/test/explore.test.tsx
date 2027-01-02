import type { ExploreCard, ExplorePage } from '@enhakkore/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initI18n } from '@/core/i18n';
import { ExploreScreen } from '@/features/explore/ExploreScreen';
import { formatWhen, savedCountry } from '@/features/explore/data';

const mockList = jest.fn();
const mockToggle = jest.fn();
const mockOpenLink = jest.fn();
let mockStatus = 'signedIn';
let mockCity: string | null = null;
let mockVotes: unknown[] = [];
let mockGroups: unknown[] = [];
/** What each screen does when it comes back in front. */
const mockOnFocus = new Set<() => void>();
const mockStore = new Map<string, string>();

jest.mock('@/core/api', () => ({
  client: { get: async () => ({ featured: [], open: mockVotes, closingSoon: [], upcoming: [], completed: [], categories: [], total: mockVotes.length }) },
  api: {
    chats: { groups: async () => ({ items: mockGroups }) },
    recaps: { list: async () => ({ items: [], hasMore: false, next: null }) },
    explore: { list: (...a: unknown[]) => mockList(...a), countries: async () => [{ code: 'TZ', name: 'Tanzania' }, { code: 'KE', name: 'Kenya' }] },
    saved: { ids: async () => ['ACTIVITY:a2'], toggle: (...a: unknown[]) => mockToggle(...a) },
  },
}));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: mockStatus, user: mockCity ? { city: mockCity } : null }) }));
jest.mock('@/core/storage/store', () => ({
  getStore: () => ({ getString: (k: string) => mockStore.get(k), set: (k: string, v: string) => mockStore.set(k, v), remove: (k: string) => mockStore.delete(k), keys: () => [...mockStore.keys()] }),
}));
jest.mock('@/core/links', () => ({ ...jest.requireActual('@/core/links'), openLink: (...a: unknown[]) => mockOpenLink(...a) }));
jest.mock('expo-router', () => { const { useEffect } = jest.requireActual('react'); const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => false }; return { router, useRouter: () => router, useFocusEffect: (run: () => void) => useEffect(() => { mockOnFocus.add(run); const leave = run() as unknown as (() => void) | undefined; return () => { mockOnFocus.delete(run); leave?.(); }; }, [run]) }; });

function card(id: string, extra: Partial<ExploreCard> = {}): ExploreCard {
  return {
    type: 'ACTIVITY', id, slug: `run-${id}`, title: `Morning run ${id}`, href: `/activities/run-${id}`, image: null, summary: null,
    category: 'Running', chip: 'fitness', city: 'Arusha', country: 'Tanzania', where: 'Arusha, Tanzania', startsAt: '2026-12-12T04:00:00.000Z',
    recurring: false, count: 3, countLabel: 'going', capacity: 20, host: 'Amani', registration: 'OPEN', official: false, global: false, ...extra,
  };
}
function page(items: ExploreCard[], extra: Partial<ExplorePage> = {}): ExplorePage {
  return { total: items.length, all: items.length, page: 1, hasMore: false, chips: [{ key: 'fitness', label: 'Fitness', count: items.length }], cities: [{ name: 'Arusha', count: items.length }], items, ...extra };
}

let client: QueryClient | null = null;
async function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await render(
    <GestureHandlerRootView><QueryClientProvider client={client}><ExploreScreen /></QueryClientProvider></GestureHandlerRootView>,
  );
}

beforeAll(() => initI18n('en'));
afterEach(() => {
  client?.clear();
  client = null;
});
beforeEach(() => {
  mockList.mockReset();
  mockToggle.mockReset();
  mockOpenLink.mockReset();
  mockStore.clear();
  mockStatus = 'signedIn';
  mockCity = null;
  mockVotes = [];
  mockGroups = [];
});

/** Only the plain list has cards, so they are all in "More to join". */
const plain = (items: ExploreCard[]) => mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'activities' && q.view ? [] : q.tab === 'events' && !q.q ? items.map((c) => ({ ...c, id: `e${c.id}`, type: 'EVENT' as const })) : items));
const openAll = async (row = 'row-more') => { await fireEvent.press(await screen.findByTestId(`${row}-all`)); };

describe('Explore', () => {
  test('opens on Tanzania activities in rows, each card once, with real counts from the server', async () => {
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'events' ? [] : q.view ? [card('a1')] : [card('a1'), card('a2')]));
    await show();
    await waitFor(() => expect(screen.getAllByTestId('explore-rail-card')).toHaveLength(2));
    expect(mockList).toHaveBeenCalledWith({ tab: 'activities', country: 'TZ', page: 1 });
    expect(within(screen.getByTestId('row-upcoming')).getByText('Morning run a1')).toBeTruthy();
    expect(within(screen.getByTestId('row-more')).getByText('Morning run a2')).toBeTruthy();
    expect(screen.getAllByText('3 going')).toHaveLength(2);
    // Rows with nothing in them are not shown.
    for (const row of ['row-events', 'row-vote', 'row-around', 'row-world']) expect(screen.queryByTestId(row)).toBeNull();
  });

  test('cards with pictures are featured at the top, never more than half of them, and no picture twice', async () => {
    const photo = (id: string, image: string) => card(id, { image });
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'events' || q.view ? [] : [photo('a1', 'https://x.test/1.jpg'), photo('a2', 'https://x.test/1.jpg'), photo('a3', 'https://x.test/3.jpg'), photo('a4', 'https://x.test/4.jpg')]));
    await show();
    await waitFor(() => expect(screen.getAllByTestId('explore-featured-card')).toHaveLength(2));
    expect(screen.getAllByTestId('explore-featured-card').map((x) => x.props.accessibilityLabel.split('.')[0])).toEqual(['Morning run a1', 'Morning run a3']);
    expect(screen.getAllByTestId('explore-rail-card')).toHaveLength(2);
  });

  test('"Around you" uses the city in the member’s own profile', async () => {
    mockCity = 'Moshi';
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'activities' && q.city === 'Moshi' ? [card('m1', { city: 'Moshi' })] : []));
    await show();
    expect(within(await screen.findByTestId('row-around')).getByText('Morning run m1')).toBeTruthy();
  });

  test('"Around the world" shows only other countries, and its full list does not change the member’s country', async () => {
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'activities' && !q.country ? [card('t1'), card('k1', { country: 'Kenya' })] : []));
    await show();
    const row = await screen.findByTestId('row-world');
    await waitFor(() => expect(within(row).getAllByTestId('explore-rail-card')).toHaveLength(1));
    expect(within(row).getByText('Morning run k1')).toBeTruthy();
    await openAll('row-world');
    await waitFor(() => expect(screen.getAllByTestId('explore-card')).toHaveLength(2));
    expect(savedCountry()).toBe('TZ');
  });

  test('open votes and joined communities have their own rows', async () => {
    mockVotes = [{ id: 'v1', slug: 'best-coach', title: 'Best coach', coverImage: null, closesAt: '2027-01-05T10:00:00.000Z', candidates: 4 }];
    mockGroups = [{ subjectType: 'COMMUNITY', subjectId: 'c1', title: 'Hikers', image: null, href: '/communities/hikers', archived: false }];
    plain([card('c1', { type: 'COMMUNITY' }), card('c2', { type: 'COMMUNITY' })]);
    await show();
    expect(within(await screen.findByTestId('row-vote')).getByText('Best coach')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Communities' }));
    expect(within(await screen.findByTestId('row-yours')).getByText('Hikers')).toBeTruthy();
    // Already joined: not offered again below.
    expect(within(await screen.findByTestId('row-popular')).getAllByTestId('explore-rail-card')).toHaveLength(1);
  });

  test('a community joined while another screen was in front shows on coming back to Explore', async () => {
    const group = (id: string, title: string) => ({ id, subjectType: 'COMMUNITY', subjectId: id, title, image: null, href: `/communities/${id}`, archived: false });
    mockGroups = [group('c1', 'Hikers')];
    plain([card('a1')]);
    await show();
    await fireEvent.press(await screen.findByRole('tab', { name: 'Communities' }));
    await within(await screen.findByTestId('row-yours')).findByText('Hikers');
    mockGroups = [...mockGroups, group('c2', 'Runners')];
    await act(async () => { await client!.invalidateQueries({ queryKey: ['chats', 'groups'], refetchType: 'none' }); });
    expect(screen.queryByText('Runners')).toBeNull();
    await act(async () => mockOnFocus.forEach((run) => run()));
    expect(await within(screen.getByTestId('row-yours')).findByText('Runners')).toBeTruthy();
  });

  test('"View all" opens the whole list with its count, and Back returns to the rows', async () => {
    plain([card('a1'), card('a2')]);
    await show();
    await openAll();
    await waitFor(() => expect(screen.getAllByTestId('explore-card')).toHaveLength(2));
    expect(screen.getByTestId('explore-count')).toHaveTextContent('2 activities · Tanzania');
    expect(screen.getAllByText('3 going of 20')).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('explore-list-close'));
    expect(screen.queryByTestId('explore-everything')).toBeNull();
    expect(screen.getByTestId('row-more')).toBeTruthy();
  });

  test('the search covers the open tab', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'Events' }));
    await waitFor(() => expect(mockList).toHaveBeenCalledWith({ tab: 'events', country: 'TZ', page: 1 }));
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.changeText(screen.getByTestId('explore-search'), ' jazz ');
    await fireEvent(screen.getByTestId('explore-search'), 'submitEditing');
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'events', country: 'TZ', q: 'jazz', page: 1 }));
  });

  test('a chosen country is remembered on this phone, and the rows follow it', async () => {
    plain([card('a1')]);
    await show();
    await openAll();
    // The country lives inside Filters now (owner decision, 30 Dec).
    await fireEvent.press(screen.getByTestId('explore-filters'));
    await fireEvent.press(screen.getByTestId('explore-country'));
    await fireEvent.press(await screen.findByText('Kenya'));
    await waitFor(() => expect(mockList).toHaveBeenCalledWith({ tab: 'activities', country: 'KE', page: 1 }));
    expect(savedCountry()).toBe('KE');
    await waitFor(() => expect(mockList).toHaveBeenCalledWith({ tab: 'activities', country: 'KE', view: 'upcoming', page: 1 }));
  });

  test('a card opens its app screen, never the website', async () => {
    const { router } = jest.requireMock('expo-router');
    router.push.mockClear();
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(await screen.findByLabelText(/^Morning run a1\./));
    expect(router.push).toHaveBeenCalledWith('/activities/run-a1');
    expect(mockOpenLink).not.toHaveBeenCalled();
  });

  test('hearts show saved items and save new ones; signed-out visitors see none', async () => {
    mockList.mockResolvedValue(page([card('a1'), card('a2')]));
    mockToggle.mockResolvedValue({ saved: true });
    await show();
    await waitFor(() => expect(screen.getByLabelText('Remove Morning run a2 from saved')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Save Morning run a1'));
    expect(mockToggle).toHaveBeenCalledWith('ACTIVITY', 'a1');
    await waitFor(() => expect(screen.getByLabelText('Remove Morning run a1 from saved')).toBeTruthy());
  });

  test('signed-out visitors see no hearts', async () => {
    mockStatus = 'signedOut';
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await screen.findByLabelText(/^Morning run a1\./);
    expect(screen.queryByTestId('explore-save')).toBeNull();
  });

  test('an honest empty state when nothing matches', async () => {
    mockList.mockResolvedValue(page([]));
    await show();
    expect(await screen.findByTestId('explore-empty')).toHaveTextContent(/No activities in Tanzania yet\./);
    // The way out is one large button; the other countries come second.
    expect(screen.getByTestId('explore-empty')).toHaveTextContent(/Start something and people close by can join\./);
    expect(within(screen.getByTestId('explore-empty')).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Create & Host', 'See all countries']);
  });

  test.each([
    ['no activities, some events', [], ['e1'], true, true],
    ['some activities, no events', ['a1'], [], false, false],
    ['neither', [], [], true, false],
    ['both', ['a1'], ['e1'], false, true],
  ])('the empty panel and the Events row do not depend on each other: %s', async (_name, activities, events, panel, row) => {
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'events' ? events.map((id) => card(id, { type: 'EVENT', title: 'Jazz night' })) : q.view ? [] : activities.map((id) => card(id))));
    await show();
    if (panel) expect(await screen.findByTestId('explore-empty')).toBeTruthy();
    if (row) expect(await screen.findByText('Jazz night')).toBeTruthy();
    if (activities.length) expect(await screen.findByText('Morning run a1')).toBeTruthy();
    if (!panel) expect(screen.queryByTestId('explore-empty')).toBeNull();
    if (!row) expect(screen.queryByText('Jazz night')).toBeNull();
  });

  test('times are shown in Tanzania time', () => {
    expect(formatWhen('2026-12-12T04:00:00.000Z')).toMatch(/07:00/);
    expect(formatWhen('not a date')).toBe('');
  });

  test('Discover and Upcoming are in Filters of the whole list, Recaps is a tab of its own, with removable chips', async () => {
    plain([card('a1')]);
    await show();
    await screen.findByTestId('row-more');
    expect(screen.queryByRole('tab', { name: 'Upcoming' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Discover' })).toBeNull();
    await openAll();
    await fireEvent.press(screen.getByTestId('explore-filters'));
    expect(screen.queryByRole('tab', { name: 'Recaps' })).toBeNull();
    expect(screen.getByTestId('filters-show')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Upcoming' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Arusha 1' }));
    await fireEvent.press(screen.getByTestId('filters-apply'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', city: 'Arusha', view: 'upcoming', page: 1 }));
    expect(screen.getByTestId('explore-active-show')).toHaveTextContent(/Upcoming/);
    expect(screen.getByLabelText('Filters, 2 on')).toBeTruthy();
    // One tap removes one filter; "Clear filters" removes the rest.
    await fireEvent.press(screen.getByTestId('explore-active-city'));
    expect(screen.queryByTestId('explore-active-city')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-active-show'));
    expect(screen.queryByTestId('explore-active-filters')).toBeNull();
  });

  test('a filter that does not fit the new tab is dropped (Voting is for events only)', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    const search = within(screen.getByTestId('explore-everything'));
    await fireEvent.press(search.getByRole('tab', { name: 'Events' }));
    await fireEvent.press(screen.getByTestId('explore-filters'));
    expect(screen.getByRole('tab', { name: 'All events' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Voting' }));
    await fireEvent.press(screen.getByTestId('filters-apply'));
    await fireEvent.press(search.getByRole('tab', { name: 'Communities' }));
    expect(screen.queryByTestId('explore-active-filters')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-filters'));
    // Communities have no "Show" group and no date.
    expect(screen.queryByTestId('filters-show')).toBeNull();
    expect(screen.queryByTestId('filters-date')).toBeNull();
  });

  test('search has its own filter button and offers recent searches and categories before any results', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await screen.findByLabelText(/^Morning run a1\./);
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    // Inside search: filters are reachable without going back to Explore.
    expect(screen.getByTestId('explore-search-bar')).toBeTruthy();
    expect(screen.getByTestId('explore-filters')).toBeTruthy();
    expect(screen.getByTestId('explore-suggestions')).toBeTruthy();
    expect(screen.queryAllByTestId('explore-card')).toHaveLength(0);
    expect(screen.queryByTestId('explore-recent')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('explore-search'), 'yoga');
    await fireEvent(screen.getByTestId('explore-search'), 'submitEditing');
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', q: 'yoga', page: 1 }));
    await fireEvent.press(screen.getByTestId('explore-search-close'));
    // Next time, the search is offered again, kept only on this phone.
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    expect(screen.getByTestId('explore-recent')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('yoga'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', q: 'yoga', page: 1 }));
    await fireEvent.press(screen.getByTestId('explore-search-close'));
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.press(screen.getByTestId('explore-recent-clear'));
    expect(screen.queryByTestId('explore-recent')).toBeNull();
  });

  test('categories are in the filters, not in a row on the page', async () => {
    const chips = [{ key: 'sports', label: 'Sports & Fitness', count: 1 }, { key: 'meetups', label: 'Meetups', count: 0 }];
    mockList.mockImplementation(async (q: Record<string, unknown>) => (q.tab === 'activities' && !q.view ? page([card('a1')], { chips }) : page([])));
    await show();
    await openAll();
    await screen.findAllByTestId('explore-card');
    expect(screen.queryByText('Sports & Fitness')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-filters'));
    const group = within(screen.getByTestId('filters-category'));
    // A category with nothing in it is not offered.
    expect(group.queryByText('Meetups')).toBeNull();
    await fireEvent.press(group.getByText('Sports & Fitness'));
    await fireEvent.press(screen.getByTestId('filters-apply'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', cat: 'sports', page: 1 }));
    expect(screen.getByTestId('explore-active-cat')).toHaveTextContent(/Sports & Fitness/);
    await fireEvent.press(screen.getByTestId('explore-active-cat'));
    expect(screen.queryByTestId('explore-active-filters')).toBeNull();
  });

  test('the search bar on the first page opens the filters straight away', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(await screen.findByTestId('explore-search-filters'));
    expect(screen.getByTestId('filters-category')).toBeTruthy();
    expect(screen.getByTestId('explore-country')).toBeTruthy();
  });

  test('an event is a poster with its day and place, not an activity card', async () => {
    mockList.mockImplementation(async (q: Record<string, unknown>) => page(q.tab === 'events' ? [card('e1', { type: 'EVENT', title: 'Jazz night' })] : []));
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'Events' }));
    const row = within(await screen.findByTestId('row-soon'));
    const poster = row.getByTestId('explore-event-card');
    expect(poster.props.accessibilityLabel).toMatch(/^Jazz night\. Sat,? 12 Dec, 07:00\. Arusha/);
    expect(row.queryByTestId('explore-rail-card')).toBeNull();
    expect(row.queryByText('Join')).toBeNull();
  });

  test('results follow the typing after a short pause', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.changeText(screen.getByTestId('explore-search'), 'sal');
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', q: 'sal', page: 1 }), { timeout: 2000 });
  });
});

