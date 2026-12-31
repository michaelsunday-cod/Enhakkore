/* Create: a short chooser, the essentials first, and everything else still reachable behind "More options". */
import { HOST_OPTIONS } from '@enhakkore/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@enhakkore/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { initI18n } from '@/core/i18n';
import en from '@/core/i18n/locales/en.json';
import { BuilderScreen } from '@/features/host/BuilderScreen';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { writeLocalCopy } from '@/features/host/data';
import { HostHomeScreen } from '@/features/host/HostHomeScreen';
import { HostSheet } from '@/features/host/sheets';
import { EMPTY, siblings, type ConfigOption, type Draft } from '@/features/host/form';

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('@/core/api', () => ({ client: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: jest.fn(async () => ({})), put: jest.fn(async () => ({})), delete: jest.fn(async () => ({})) }, api: {} }));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { name: 'Sample Host', country: null } }) }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router };
});
const { router } = jest.requireMock('expo-router');

const options = HOST_OPTIONS.map((o) => ({
  ...o, categoryId: 'cat', alwaysReviewed: false,
  fields: o.key === 'running' ? [{ key: 'distance', label: 'Distance', type: 'number', required: true }, { key: 'pace', label: 'Pace', type: 'text' }] : [],
})) as unknown as ConfigOption[];
const draft: Draft = {
  id: 'd1', optionKey: 'meetup', destination: 'ACTIVITY', title: 'Sample meetup', publishedId: null, updatedAt: '2026-12-30T09:00:00Z',
  data: { ...EMPTY, optionKey: 'meetup', destination: 'ACTIVITY', title: 'Sample meetup', description: 'A long enough description of the meetup.', startDate: '2027-01-20', countryId: 'tz', venue: 'Sample Hall' },
};
let client: QueryClient;
const show = (ui: ReactElement) => render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

beforeAll(() => initI18n('en'));
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  mockPost.mockReset();
  for (const f of ['push', 'back', 'replace']) router[f].mockClear();
  mockGet.mockReset().mockImplementation(async (path: string) => {
    if (path === '/host/builder/config') return { options, context: { canPublishEvents: false, canPublishActivities: false, verifiedOrganizer: false, approvedOrganiser: false, age: 30 }, destinations: [] };
    if (path === '/host/builder/drafts') return { items: [draft] };
    if (path === '/host/builder/mine') return { items: [] };
    if (path === '/public/countries') return [{ id: 'tz', slug: 'tanzania', name: 'Tanzania', code: 'TZ', currency: 'TZS', timezone: 'Africa/Dar_es_Salaam' }];
    return { cities: [], groups: [], items: [] };
  });
});
afterEach(() => client.clear());

test('the chooser lists what can be made; a group with several kinds asks which', async () => {
  await show(<HostHomeScreen />);
  for (const g of ['sports', 'activities', 'meetups', 'nightlife', 'events', 'travel']) expect(await screen.findByTestId(`host-group-${g}`)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('host-group-meetups'));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/host/new', params: { kind: 'meetup' } });
  await fireEvent.press(screen.getByTestId('host-group-sports'));
  await fireEvent.press(screen.getByTestId('host-kind-running'));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/host/new', params: { kind: 'running' } });
  expect(await screen.findByTestId('host-draft-d1')).toBeTruthy();
  expect(screen.getByTestId('host-draft-delete-d1')).toBeTruthy();
});

test('essentials show at once with what the kind needs; the rest opens under More options', async () => {
  await show(<BuilderScreen kind="running" />);
  for (const id of ['host-cover', 'host-title', 'host-kind-chip', 'host-row-when', 'host-row-time', 'host-row-where', 'host-description', 'host-row-field-distance', 'host-decision', 'host-preview']) expect(await screen.findByTestId(id)).toBeTruthy();
  const later = ['host-row-join', 'host-row-host', 'host-row-field-pace', 'host-row-more', 'host-gallery-add'];
  for (const id of later) expect(screen.queryByTestId(id)).toBeNull();
  await fireEvent.press(screen.getByTestId('host-more-toggle'));
  for (const id of later) expect(screen.getByTestId(id)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('host-type-football'));
  expect(screen.getByText('New football')).toBeTruthy();
});

test('a trip shows its dates and price without opening More options', async () => {
  await show(<BuilderScreen kind="safari" />);
  expect(await screen.findByTestId('host-row-trip')).toBeTruthy();
  expect(screen.getByTestId('host-row-join')).toBeTruthy();
  expect(screen.getByText(en.host.addCoverRequired)).toBeTruthy();
});

test('the type chips always include the chosen kind', () => {
  const last = options.filter((o) => ['sports', 'running', 'football', 'basketball', 'tennis', 'hiking', 'cycling'].includes(o.key)).at(-1)!;
  const chips = siblings(options, last);
  expect(chips).toHaveLength(5);
  expect(chips[0]!.key).toBe(last.key);
});

test.each([[false, 'host-done-done', 'host-done-waiting'], [true, 'host-done-waiting', 'host-done-done']])('review %s ends on %s, only after the server answers', async (review, shown, not) => {
  mockPost.mockImplementation(async (path: string) => (path.endsWith('/publish') ? { type: 'ACTIVITY', slug: 'sample-meetup', review, visibility: 'PUBLIC', message: 'Thanks.' } : { id: 'd1' }));
  await show(<BuilderScreen draftId="d1" />);
  await fireEvent.press(await screen.findByTestId('host-preview'));
  await fireEvent.press(screen.getByTestId('host-publish'));
  expect(mockPost).not.toHaveBeenCalled(); // the rules first
  await fireEvent(screen.getByTestId('host-rules'), 'valueChange', true);
  await fireEvent.press(screen.getByTestId('host-publish'));
  await waitFor(() => expect(screen.getByTestId(shown, { includeHiddenElements: true })).toBeTruthy(), { timeout: 3000 });
  expect(screen.queryByTestId(not, { includeHiddenElements: true })).toBeNull();
});

test('co-hosts are shown by plain username', async () => {
  await show(<HostSheet visible f={{ ...EMPTY, coHosts: ['sample_runner'] }} set={jest.fn()} patch={jest.fn()} errors={{}} onClose={jest.fn()} isTrip={false} />);
  expect(screen.getByText('sample_runner')).toBeTruthy();
  expect(screen.queryByText(/@/)).toBeNull();
});

/** Opens the draft, ticks the rules and presses Publish. */
async function publish(ui: ReactElement) {
  await show(ui);
  await fireEvent.press(await screen.findByTestId('host-preview'));
  await fireEvent(screen.getByTestId('host-rules'), 'valueChange', true);
  await fireEvent.press(screen.getByTestId('host-publish'));
}
const published = () => mockPost.mock.calls.filter(([path]) => String(path).endsWith('/publish')).length;

test('P1-42: a trip sent for review is not said to be under "What you host"', async () => {
  mockPost.mockImplementation(async (path: string) => (path.endsWith('/publish') ? { type: 'TRAVEL', slug: 'trip', review: true, visibility: 'PUBLIC', message: 'Thanks.' } : { id: 'd1' }));
  await publish(<BuilderScreen draftId="d1" />);
  await waitFor(() => expect(screen.getByTestId('host-done-waiting', { includeHiddenElements: true })).toBeTruthy(), { timeout: 3000 });
  expect(screen.queryByText(en.host.finish.mine, { includeHiddenElements: true })).toBeNull();
});

test('P1-43: when only the answer was lost, a second try ends on the listing, not on an error', async () => {
  const usual = mockGet.getMockImplementation()!;
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/host/builder/drafts/d1') return { ...draft, publishedType: 'ACTIVITY', publishedId: 'a1' };
    if (path === '/host/builder/mine') return { items: [{ type: 'ACTIVITY', id: 'a1', slug: 'sample-meetup', title: 'Sample meetup', status: 'PENDING_REVIEW', visibility: 'PUBLIC', url: '/activities/sample-meetup' }] };
    return usual(path);
  });
  mockPost.mockImplementation(async () => { throw new ApiError(409, 'already_published', 'This was already published.'); });
  await publish(<BuilderScreen draftId="d1" />);
  await waitFor(() => expect(screen.getByTestId('host-done-waiting', { includeHiddenElements: true })).toBeTruthy(), { timeout: 3000 });
});

test('P1-43: with no signal and nothing saved yet it does not publish, so nothing can be made twice', async () => {
  setStoreForTests(memoryStore());
  writeLocalCopy({ f: draft.data as never, draftId: null, savedAt: Date.now() });
  mockPost.mockImplementation(async () => { throw new ApiError(0, 'network', 'No connection'); });
  await publish(<BuilderScreen resumeLocal />);
  await waitFor(() => expect(screen.getByText(en.host.publishOffline)).toBeTruthy());
  expect(published()).toBe(0);
  setStoreForTests(null);
});
