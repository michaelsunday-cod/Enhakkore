/* Experiences, Travel and Impact in the agreed design: the shared top row, the category row, the picture rows, the detail pages and the finish screens. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Linking } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initI18n } from '@/core/i18n';
import en from '@/core/i18n/locales/en.json';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { ExperiencesScreen } from '@/features/experiences/ExperiencesScreen';
import { PlaceScreen } from '@/features/experiences/PlaceScreen';
import { ImpactScreen } from '@/features/impact/ImpactScreen';
import { ProjectScreen } from '@/features/impact/ProjectScreen';
import { VolunteerScreen, withSkill } from '@/features/impact/VolunteerScreen';
import { SuggestScreen } from '@/features/suggest/SuggestScreen';
import { serviceIcon } from '@/features/travel/services';
import { TravelScreen } from '@/features/travel/TravelScreen';
import { TripApplyScreen } from '@/features/travel/TripApplyScreen';
import { TripScreen } from '@/features/travel/TripScreen';

const mockApi = {
  experiences: { showcase: jest.fn(), places: jest.fn(), place: jest.fn() },
  explore: { countries: jest.fn(async () => [{ code: 'TZ', name: 'Tanzania' }]) },
  saved: { ids: jest.fn(async () => [] as unknown[]), toggle: jest.fn(async () => ({ saved: true })) },
  travel: { trips: jest.fn(), trip: jest.fn(), apply: jest.fn() },
  impact: { projects: jest.fn(), project: jest.fn() },
  site: jest.fn(),
  enquiry: jest.fn(),
};
const mockPost = jest.fn();
jest.mock('@/core/api', () => ({ get api() { return mockApi; }, client: { get: jest.fn(async () => ({})), post: (...a: unknown[]) => mockPost(...a) } }));
const mockSession = { status: 'signedIn', user: { name: 'Sample Guest', phone: '+255 700 333 888', email: 'sample@example.test' } as object | null };
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => mockSession }));
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const router = { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: (...a: unknown[]) => mockReplace(...a), canGoBack: () => true };
  return { router, useRouter: () => router, useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});

const place = (id: string, over: object = {}) => ({ id, slug: id, name: `Place ${id}`, image: null, category: { name: 'Restaurant', section: 'FOOD' }, city: { name: 'Dar es Salaam' }, sponsored: false, visitedAt: null, ...over });
const listing = { slug: 'sample-trip', title: 'Sample trip', subtitle: null, summary: 'A short sample trip.', destinationLabel: 'Arusha', durationDays: 3, durationNights: 2, basePrice: 270_000, currency: 'TZS', priceTiers: [], heroImage: null, isPast: false, departures: [] };
const departure = (id: string, over: object = {}) => ({ id, startDate: '2099-03-01', endDate: '2099-03-03', seatsLeft: 4, bookable: true, price: 270_000, bookingDeadline: null, past: false, capacity: 12, ...over });
const trip = { ...listing, id: 't1', description: 'A short sample trip.', departureCity: null, meetingPoint: null, accommodation: null, transport: null, minParticipants: null, includes: ['Transport from Arusha', 'Breakfast'], excludes: ['Flights'], toConfirm: [], requirements: [], paymentInstructions: null, cancellationPolicy: null, galleryItems: [], videoUrl: null, itinerary: [], depositAmount: 50_000, departures: [departure('d1', { seatsLeft: 0, bookable: false }), departure('d2', { price: 300_000 }), departure('d3', { price: 310_000 })] };
const project = (slug: string, over: object = {}) => ({ slug, title: `Project ${slug}`, summary: 'What it does.', description: 'What it does.', location: 'Mkuranga', category: 'EDUCATION', status: 'ACTIVE', heroImage: null, gallery: [], beneficiaryGroup: null, beneficiaries: null, completedAt: null, videoUrl: null, funding: null, partnerName: null, partnerNote: null, updates: [], ...over });

let client: QueryClient;
async function show(node: ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<GestureHandlerRootView><QueryClientProvider client={client}>{node}</QueryClientProvider></GestureHandlerRootView>);
}

beforeAll(() => initI18n('en'));
beforeEach(() => {
  setStoreForTests(memoryStore());
  jest.clearAllMocks();
  mockSession.status = 'signedIn';
  mockApi.site.mockResolvedValue({ settings: { contact: { numbers: [] }, whatsapp: {} } });
  mockApi.experiences.showcase.mockResolvedValue({ featured: [place('paid', { sponsored: true })], visits: [], videos: [] });
  mockApi.experiences.places.mockImplementation(async (query: { section?: string }) => ({ items: query.section && query.section !== 'FOOD' ? [] : [place('one'), place('two')], total: 2, page: 1, hasMore: false }));
  mockApi.travel.trips.mockResolvedValue({ items: [{ ...listing, nextDeparture: departure('d1') }, { ...listing, slug: 'other', title: 'Beach days', destinationLabel: 'Zanzibar', nextDeparture: null }] });
  mockApi.travel.trip.mockResolvedValue(trip);
  mockApi.impact.projects.mockResolvedValue([project('a'), project('b'), project('c', { status: 'COMPLETED' })]);
});
afterEach(() => {
  client.clear();
  setStoreForTests(null);
});

describe('Experiences', () => {
  it('opens on rows of picture cards, with the tab named for screen readers and no heading written out', async () => {
    await show(<ExperiencesScreen />);
    expect(screen.getByRole('header', { name: 'Experiences' })).toBeTruthy();
    expect(screen.queryByText('Experiences')).toBeNull();
    expect(await screen.findByTestId('xp-featured')).toBeTruthy();
    expect(await screen.findByTestId('xp-row-FOOD')).toBeTruthy();
    expect(screen.queryByTestId('xp-row-STAYS')).toBeNull();
    // A place that paid always says so.
    expect(screen.getByText('Paid promotion')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('xp-saved'));
    expect(mockPush).toHaveBeenCalledWith('/account/saved');
  });

  it('a category, a search and "View all" open the full list; All goes back to the rows', async () => {
    await show(<ExperiencesScreen />);
    await fireEvent.press(screen.getByTestId('xp-chip-FOOD'));
    expect(await screen.findByTestId('xp-list')).toBeTruthy();
    expect(screen.getByTestId('xp-chip-FOOD').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('xp-chip-ALL'));
    expect(screen.getByTestId('xp-rows')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('xp-search'), 'coffee');
    await fireEvent(screen.getByTestId('xp-search'), 'submitEditing');
    expect(await screen.findByText(/coffee/)).toBeTruthy();
    expect(mockApi.experiences.places).toHaveBeenCalledWith(expect.objectContaining({ q: 'coffee' }));
  });

  it('"More" appears only when the categories do not all fit, and lists every one', async () => {
    await show(<ExperiencesScreen />);
    expect(screen.queryByTestId('xp-more')).toBeNull();
    await fireEvent(screen.getByTestId('xp-categories'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 66 } } });
    await fireEvent(screen.getByTestId('xp-categories-row'), 'contentSizeChange', 520, 66);
    await fireEvent.press(screen.getByTestId('xp-more'));
    expect(await screen.findByText('Venues & Spaces')).toBeTruthy();
  });
});

describe('a place page', () => {
  const detail = (over: object = {}) => ({ place: { ...place('one'), infoSource: 'VERIFIED', ...over }, reviews: [], deals: [], media: [], rating: null });

  it('has buttons only for what the place has, and keeps reviews and reporting', async () => {
    mockApi.experiences.place.mockResolvedValue(detail({ phone: '+255 700 111 222', address: 'Sample Road 1' }));
    await show(<PlaceScreen slug="one" />);
    expect(await screen.findByTestId('place-map')).toBeTruthy();
    expect(screen.getByTestId('place-call')).toBeTruthy();
    expect(screen.queryByTestId('place-website')).toBeNull();
    expect(screen.getByTestId('place-write-review')).toBeTruthy();
    expect(screen.getByText(en.happening.report)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('place-save'));
    await waitFor(() => expect(mockApi.saved.toggle).toHaveBeenCalledWith('PLACE', 'one'));
  });

  it('signed out there is no Save', async () => {
    mockSession.status = 'signedOut';
    mockApi.experiences.place.mockResolvedValue(detail());
    await show(<PlaceScreen slug="one" />);
    expect(await screen.findByTestId('place-write-review')).toBeTruthy();
    expect(screen.queryByTestId('place-save')).toBeNull();
    expect(screen.queryByTestId('place-tiles')).toBeNull();
  });
});

describe('Travel', () => {
  it('keeps Upcoming and Completed, opens your trips, and searches the trips on the page', async () => {
    await show(<TravelScreen />);
    expect(await screen.findByText('4 places left')).toBeTruthy();
    expect(screen.getByTestId('travel-tab-completed')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('travel-my-trips'));
    expect(mockPush).toHaveBeenCalledWith('/account/trips');
    await fireEvent.changeText(screen.getByTestId('travel-search'), 'zanz');
    expect(screen.queryByText('Sample trip')).toBeNull();
    expect(screen.getByText('Beach days')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('travel-search'), 'nothing like it');
    expect(screen.getByTestId('travel-no-match')).toBeTruthy();
  });

  it('joins on the chosen date at its own price; a full date cannot be chosen', async () => {
    await show(<TripScreen slug="sample-trip" />);
    await screen.findByTestId('trip-dates');
    expect(screen.getByTestId('trip-date-0').props.accessibilityState).toMatchObject({ selected: false, disabled: true });
    expect(screen.getByTestId('trip-date-1').props.accessibilityState.selected).toBe(true);
    expect(screen.getByText('TZS 300,000')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trip-date-2'));
    expect(screen.getByText('TZS 310,000')).toBeTruthy();
    expect(screen.getByText('Booking deposit: TZS 50,000 / person')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trip-join'));
    expect(mockPush).toHaveBeenCalledWith('/travel/sample-trip/apply?departure=d3');
  });

  it('once the places are held the finish screen waits (no tick) and leads to the payment page', async () => {
    mockApi.travel.apply.mockResolvedValue({ reference: 'ENH-SAMPLE' });
    await show(<TripApplyScreen slug="sample-trip" departure="d3" />);
    await fireEvent.press(await screen.findByTestId('apply-send'));
    expect(mockApi.travel.apply).not.toHaveBeenCalled(); // The terms are not accepted yet.
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByTestId('apply-send'));
    expect(await screen.findByTestId('trip-apply-done-waiting', { includeHiddenElements: true })).toBeTruthy();
    expect(mockApi.travel.apply).toHaveBeenCalledWith(expect.objectContaining({ departureId: 'd3', travellers: [{ fullName: 'Sample Guest' }] }));
    expect(screen.getByText('ENH-SAMPLE')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('trip-apply-pay'));
    expect(mockReplace).toHaveBeenCalledWith('/account/applications/ENH-SAMPLE');
  });

  it('a refused application shows the reason and no finish screen', async () => {
    mockApi.travel.apply.mockRejectedValue(new TypeError('Network request failed'));
    await show(<TripApplyScreen slug="sample-trip" />);
    await fireEvent.press(await screen.findByRole('checkbox'));
    await fireEvent.press(screen.getByTestId('apply-send'));
    await waitFor(() => expect(mockApi.travel.apply).toHaveBeenCalled());
    expect(screen.queryByTestId('trip-apply-done')).toBeNull();
    expect(screen.getByTestId('apply-send')).toBeTruthy();
  });

  it('matches an included service to its icon, and ticks one it does not know', () => {
    expect([serviceIcon('Transport from Arusha'), serviceIcon('Breakfast'), serviceIcon('Park entry fees'), serviceIcon('Surprise')]).toEqual(['map', 'utensils', 'ticket', 'check']);
  });
});

describe('Impact', () => {
  it('puts a real project on top, the others in rows, and Give and Help under it', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await show(<ImpactScreen />);
    expect(await screen.findByTestId('impact-story')).toBeTruthy();
    expect(screen.getAllByTestId('impact-card')).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('impact-help'));
    expect(mockPush).toHaveBeenCalledWith('/impact/volunteer');
    // iPhone gives on the website.
    await fireEvent.press(screen.getByTestId('impact-donate'));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('/donate'));
    // No WhatsApp number set: nobody to talk to about partnering.
    expect(screen.queryByTestId('impact-way-partner')).toBeNull();
    open.mockRestore();
  });

  it('a project shows a total only when the server sends one', async () => {
    mockApi.impact.project.mockResolvedValue(project('a'));
    await show(<ProjectScreen slug="a" />);
    expect(await screen.findByTestId('project-donate')).toBeTruthy();
    expect(screen.getByTestId('project-volunteer')).toBeTruthy();
    expect(screen.queryByTestId('project-funding')).toBeNull();
  });

  it('skill chips write into the same skills field that is sent', async () => {
    expect(withSkill('Teaching, driving', 'Driving')).toBe('Teaching');
    mockApi.enquiry.mockResolvedValue({ reference: 'VOL-SAMPLE' });
    await show(<VolunteerScreen />);
    await fireEvent.press(screen.getByTestId('volunteer-skill-cooking'));
    await fireEvent.press(screen.getByTestId('volunteer-send'));
    expect(mockApi.enquiry).not.toHaveBeenCalled(); // A message is still needed.
    await fireEvent.changeText(screen.getByLabelText('Message'), 'I can help on Saturdays');
    await fireEvent.press(screen.getByTestId('volunteer-send'));
    expect(await screen.findByTestId('volunteer-done-waiting', { includeHiddenElements: true })).toBeTruthy();
    expect(mockApi.enquiry).toHaveBeenCalledWith(expect.objectContaining({ details: { 'Skills (optional)': 'Cooking' } }));
  });
});

test('a community request ends on the finish screen, waiting for the team', async () => {
  mockPost.mockResolvedValue({ message: 'Request sent.' });
  await show(<SuggestScreen section="SPORTS" />);
  await fireEvent.press(screen.getByTestId('suggest-send'));
  expect(mockPost).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByTestId('suggest-interest'), 'Rugby');
  await fireEvent.changeText(screen.getByTestId('suggest-name'), 'Rugby Sample');
  await fireEvent.changeText(screen.getByTestId('suggest-reason'), 'We play every Saturday.');
  await fireEvent.press(screen.getByTestId('suggest-send'));
  expect(await screen.findByTestId('suggest-done-waiting', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId('suggest-back')).toBeTruthy();
});
