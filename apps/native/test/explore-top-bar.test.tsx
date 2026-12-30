/* The agreed Explore top row (logo, Create, Search, account), underlined tabs, country in Filters, and the theme fade. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Appearance, StyleSheet, Text as RNText } from 'react-native';
import { initI18n } from '@/core/i18n';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { resetColourThemeForTests, chooseColourTheme } from '@/core/settings/colourTheme';
import { ExploreScreen } from '@/features/explore/ExploreScreen';
import { chooseTheme } from '@/redesign/themeChoice';
import { buildTheme, ThemeProvider, useTheme } from '@/ui';

const mockList = jest.fn();
jest.mock('@/core/api', () => ({
  api: {
    explore: { list: (...a: unknown[]) => mockList(...a), countries: async () => [{ code: 'TZ', name: 'Tanzania' }] },
    saved: { ids: async () => [], toggle: jest.fn() },
    themes: { available: jest.fn(async () => ({ enabled: [], default: 'monochrome', version: 1 })), mine: jest.fn(), choose: jest.fn() },
  },
}));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedOut', user: null }) }));
const mockPush = jest.fn();
jest.mock('expo-router', () => { const router = { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn(), canGoBack: () => false }; return { router, useRouter: () => router }; });
let mockReduce = false;
jest.mock('@/ui/motion', () => ({ ...jest.requireActual('@/ui/motion'), useReducedMotion: () => mockReduce }));

beforeAll(() => initI18n('en'));
beforeEach(() => {
  setStoreForTests(memoryStore());
  resetColourThemeForTests();
  mockList.mockReset().mockResolvedValue({ total: 0, all: 0, page: 1, hasMore: false, chips: [], cities: [], items: [] });
  mockPush.mockReset();
  mockReduce = false;
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});
afterEach(async () => {
  await act(async () => chooseTheme('system'));
  jest.restoreAllMocks();
  setStoreForTests(null);
});

async function showExplore() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={client}><ExploreScreen /></QueryClientProvider>);
}

describe('Explore top row (agreed mockup)', () => {
  it('shows the Enhakkore logo with Create, Search and the account, and no big title or country button in it', async () => {
    await showExplore();
    expect(screen.getByTestId('explore-brand')).toHaveTextContent('Enhakkore');
    expect(screen.getByTestId('explore-create')).toBeTruthy();
    expect(screen.getByTestId('explore-search-button')).toBeTruthy();
    expect(screen.getByTestId('account-button')).toBeTruthy();
    // Country and search are not in the first row any more.
    expect(screen.queryByTestId('explore-country')).toBeNull();
    expect(screen.queryByTestId('explore-search')).toBeNull();
  });

  it('the profile icon opens your account', async () => {
    await showExplore();
    await fireEvent.press(screen.getByTestId('account-button'));
    expect(mockPush).toHaveBeenCalledWith('/me');
  });

  it('Create opens Create & Host', async () => {
    await showExplore();
    await fireEvent.press(screen.getByTestId('explore-create'));
    expect(mockPush).toHaveBeenCalledWith('/host');
  });

  it('Search opens a field and closing it clears the search', async () => {
    await showExplore();
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    await fireEvent.changeText(screen.getByTestId('explore-search'), 'run');
    await fireEvent(screen.getByTestId('explore-search'), 'submitEditing');
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'run' }));
    expect(screen.getByText(/run/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('explore-search-button'));
    expect(screen.queryByTestId('explore-search')).toBeNull();
    // Back to the unsearched list (served from the cache, so no new request is needed).
    expect(screen.queryByText(/run/)).toBeNull();
  });

  it('Activities, Communities and Events are underlined tabs', async () => {
    await showExplore();
    const on = StyleSheet.flatten(screen.getByTestId('explore-tab-activities').props.style);
    const off = StyleSheet.flatten(screen.getByTestId('explore-tab-events').props.style);
    expect(on.borderBottomWidth).toBe(3);
    expect(on.borderColor).not.toBe('transparent');
    expect(off.borderColor).toBe('transparent');
  });

  it('the country is chosen from Filters', async () => {
    await showExplore();
    await fireEvent.press(screen.getByTestId('explore-filters'));
    expect(screen.getByTestId('explore-country')).toBeTruthy();
    expect(screen.getByLabelText(/Country: Tanzania/)).toBeTruthy();
  });

  it('keeps the old "Create & Host" card out: the Create button replaces it', async () => {
    await showExplore();
    expect(screen.queryByTestId('explore-host-banner')).toBeNull();
  });
});

const Probe = () => <RNText testID="probe">{useTheme().name}</RNText>;

describe('theme fade', () => {
  it('lays the old background over the new theme and fades it away when the theme changes', async () => {
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.queryByTestId('theme-fade')).toBeNull();
    const before = buildTheme('monochrome', 'light').colors.background;
    await act(async () => chooseTheme('dark'));
    expect(screen.getByTestId('probe')).toHaveTextContent('dark');
    const veil = screen.getByTestId('theme-fade');
    expect(StyleSheet.flatten(veil.props.style).backgroundColor).toBe(before);
    expect(veil.props.pointerEvents).toBe('none');
  });

  it('also fades when a different colour theme is chosen', async () => {
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await act(async () => { await chooseColourTheme('raspberry', null); });
    expect(screen.getByTestId('theme-fade')).toBeTruthy();
  });

  it('shows the new theme at once, with no fade, when the phone asks for reduced motion', async () => {
    mockReduce = true;
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await act(async () => chooseTheme('dark'));
    expect(screen.getByTestId('probe')).toHaveTextContent('dark');
    expect(screen.queryByTestId('theme-fade')).toBeNull();
  });

  it('never fades a fixed theme (the opening animation, previews)', async () => {
    await render(<ThemeProvider fixed={{ id: 'midnight-horizon', mode: 'dark' }}><Probe /></ThemeProvider>);
    await act(async () => chooseTheme('light'));
    expect(screen.queryByTestId('theme-fade')).toBeNull();
  });
});
