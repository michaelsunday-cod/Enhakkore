import type { ExploreCard, ExplorePage } from '@enhakkore/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { initI18n } from '@/core/i18n';
import { ExploreScreen } from '@/features/explore/ExploreScreen';
import { formatWhen, savedCountry } from '@/features/explore/data';

const mockList = jest.fn();
const mockToggle = jest.fn();
const mockOpenLink = jest.fn();
let mockStatus = 'signedIn';
const mockStore = new Map<string, string>();

jest.mock('@/core/api', () => ({
  api: {
    explore: { list: (...a: unknown[]) => mockList(...a), countries: async () => [{ code: 'TZ', name: 'Tanzania' }, { code: 'KE', name: 'Kenya' }] },
    saved: { ids: async () => ['ACTIVITY:a2'], toggle: (...a: unknown[]) => mockToggle(...a) },
  },
}));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: mockStatus }) }));
jest.mock('@/core/storage/store', () => ({
  getStore: () => ({ getString: (k: string) => mockStore.get(k), set: (k: string, v: string) => mockStore.set(k, v), remove: (k: string) => mockStore.delete(k), keys: () => [...mockStore.keys()] }),
}));
jest.mock('@/core/links', () => ({ ...jest.requireActual('@/core/links'), openLink: (...a: unknown[]) => mockOpenLink(...a) }));
jest.mock('expo-router', () => { const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => false }; return { router, useRouter: () => router }; });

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
    <QueryClientProvider client={client}>
      <ExploreScreen />
    </QueryClientProvider>,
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
});

describe('Explore', () => {
  test('opens on Tanzania activities and shows real counts from the server', async () => {
    mockList.mockResolvedValue(page([card('a1'), card('a2')]));
    await show();
    await waitFor(() => expect(screen.getAllByTestId('explore-card')).toHaveLength(2));
    expect(mockList).toHaveBeenCalledWith({ tab: 'activities', country: 'TZ', page: 1 });
    expect(screen.getByTestId('explore-count')).toHaveTextContent('2 activities · Tanzania');
    expect(screen.getAllByText('3 going of 20')).toHaveLength(2);
  });

  test('tabs, chips and search change what is asked for', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await waitFor(() => expect(screen.getAllByTestId('explore-card')).toHaveLength(1));
    await fireEvent.press(screen.getByRole('tab', { name: 'Events' }));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'events', country: 'TZ', page: 1 }));
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.changeText(screen.getByTestId('explore-search'), ' jazz ');
    await fireEvent(screen.getByTestId('explore-search'), 'submitEditing');
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'events', country: 'TZ', q: 'jazz', page: 1 }));
  });

  test('a chosen country is remembered on this phone', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    // The country lives inside Filters now (owner decision, 30 Dec).
    await fireEvent.press(screen.getByTestId('explore-filters'));
    await fireEvent.press(screen.getByTestId('explore-country'));
    await fireEvent.press(await screen.findByText('Kenya'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'KE', page: 1 }));
    expect(savedCountry()).toBe('KE');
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
    mockList.mockResolvedValueOnce(page([]));
    await show();
    expect(await screen.findByTestId('explore-empty')).toHaveTextContent(/^No activities in Tanzania yet\./);
  });

  test('times are shown in Tanzania time', () => {
    expect(formatWhen('2026-12-12T04:00:00.000Z')).toMatch(/07:00/);
    expect(formatWhen('not a date')).toBe('');
  });

  test('Discover, Upcoming and Recaps are not on the screen: they are in Filters, with removable chips', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await screen.findByLabelText(/^Morning run a1\./);
    expect(screen.queryByRole('tab', { name: 'Upcoming' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Discover' })).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-filters'));
    expect(screen.getByTestId('filters-show')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Upcoming' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Arusha 1' }));
    await fireEvent.press(screen.getByTestId('filters-apply'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', city: 'Arusha', view: 'upcoming', page: 1 }));
    expect(screen.getByTestId('explore-active-show')).toHaveTextContent(/Upcoming/);
    expect(screen.getByLabelText('Filters, 2 on')).toBeTruthy();
    // One tap removes one filter; "Clear filters" removes the rest.
    await fireEvent.press(screen.getByTestId('explore-active-city'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', view: 'upcoming', page: 1 }));
    expect(screen.queryByTestId('explore-active-city')).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-active-show'));
    expect(screen.queryByTestId('explore-active-filters')).toBeNull();
  });

  test('a filter that does not fit the new tab is dropped (Voting is for events only)', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'Events' }));
    await fireEvent.press(screen.getByTestId('explore-filters'));
    expect(screen.getByRole('tab', { name: 'All events' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Voting' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Recaps' })).toBeNull();
    await fireEvent.press(screen.getByTestId('filters-clear'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Communities' }));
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

  test('results follow the typing after a short pause', async () => {
    mockList.mockResolvedValue(page([card('a1')]));
    await show();
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.changeText(screen.getByTestId('explore-search'), 'sal');
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ tab: 'activities', country: 'TZ', q: 'sal', page: 1 }), { timeout: 2000 });
  });
});

