/* Who is coming, on an event's or activity's page: faces only of the people the server lets this member see. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initI18n } from '../src/core/i18n';
import { setStoreForTests } from '../src/core/storage/store';
import { ThemeProvider } from '../src/ui';

const mockGet = jest.fn();
let mockStatus = 'signedIn';
jest.mock('../src/core/api', () => ({ API_URL: 'http://localhost', api: { saved: { ids: jest.fn(async () => []) } }, client: { get: (path: string) => mockGet(path) } }));
jest.mock('../src/core/session/SessionProvider', () => ({ useSession: () => ({ status: mockStatus, user: { id: 'u1' } }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true } }));

import { GoingRow } from '../src/features/happenings/parts';

/** The faces are hidden from screen readers, which hear the number instead. */
const HIDDEN = { includeHiddenElements: true };
const person = (id: string, name: string, more = {}) => ({ id, name, avatarUrl: null, ...more });
let client: QueryClient;
const show = () => render(
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <QueryClientProvider client={client}><ThemeProvider><GoingRow kind="ACTIVITY" subjectId="a1" count={12} onPress={jest.fn()} /></ThemeProvider></QueryClientProvider>
  </SafeAreaProvider>,
);

beforeAll(() => initI18n('en'));
beforeEach(() => {
  const map = new Map<string, string>();
  setStoreForTests({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k), keys: () => [...map.keys()] });
  mockGet.mockReset();
  mockStatus = 'signedIn';
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});
afterEach(() => client.clear());

test('the host comes first, then the others, and the whole number is said', async () => {
  mockGet.mockResolvedValue({ count: 12, visible: true, items: [person('p1', 'neema'), person('p2', 'juma', { removed: true }), person('p3', 'asha', { isOrganizer: true })] });
  await show();
  await screen.findByTestId('going-faces', HIDDEN);
  expect(screen.getByTestId('going-row').props.accessibilityLabel).toMatch(/^12 /);
  const shown = JSON.stringify(screen.toJSON());
  expect(shown.indexOf('"AS"')).toBeGreaterThan(-1);
  expect(shown.indexOf('"AS"')).toBeLessThan(shown.indexOf('"NE"'));
  // Someone taken out of the activity is not shown.
  expect(shown).not.toContain('"JU"');
});

test('when the host keeps the list private there are no faces, only the number', async () => {
  mockGet.mockResolvedValue({ count: 12, visible: false, items: [] });
  await show();
  expect((await screen.findByTestId('going-row')).props.accessibilityLabel).toMatch(/^12 /);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  expect(screen.queryByTestId('going-faces', HIDDEN)).toBeNull();
});

test('a visitor who is not signed in is not even asked about', async () => {
  mockStatus = 'signedOut';
  await show();
  expect(screen.getByTestId('going-row')).toBeTruthy();
  expect(screen.queryByTestId('going-faces', HIDDEN)).toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
});
