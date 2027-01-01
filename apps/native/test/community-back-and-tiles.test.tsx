/* Two things the iPhone check found: the community page's Back button had no name for a test to press,
   and the Gaming Hub's tiles broke a long word in the middle ("Communiti-es"). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { initI18n } from '@/core/i18n';
import { CommunityScreen } from '@/features/communities/CommunityScreen';
import { Tile } from '@/features/gaming/GamingScreens';
import { ConfirmProvider } from '@/ui';
import { buildTheme } from '@/ui/theme';

const mockBack = jest.fn();
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: () => mockBack(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useLocalSearchParams: () => ({}), useFocusEffect: () => undefined };
});
const mockCommunity = {
  community: { id: 'c1', slug: 'runners', name: 'Sample Runners', kind: 'COMMUNITY', summary: 'Made up.', description: null, country: 'Tanzania', scope: 'COUNTRY', members: 2, accessType: 'PUBLIC', official: false, chatEnabled: true, groups: 0, rules: null, coverUrl: null, logoUrl: null },
  viewer: null, parent: null, club: null, groups: [], activities: [], announcements: [], team: [],
};
jest.mock('@/core/api', () => ({
  api: new Proxy({}, { get: (_, area) => (typeof area !== 'string' ? undefined : new Proxy({}, { get: (__, key) => (typeof key !== 'string' ? undefined : async () => (area === 'communities' ? mockCommunity : { items: [] })) })) }),
  client: { get: async () => mockCommunity, post: async () => ({}) },
}));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { id: 'me' } }) }));

beforeAll(() => initI18n('en'));

it('a community page goes back with the same button as every other page', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}><ConfirmProvider><CommunityScreen slug="runners" /></ConfirmProvider></QueryClientProvider>);
  await screen.findByTestId('community-page');
  await fireEvent.press(screen.getByTestId('back-button'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  client.clear();
});

it('a Gaming Hub tile keeps its name on one line and shrinks it to fit', async () => {
  await render(<Tile icon="people-outline" title="Communities" note="One per game" testID="tile" />);
  const name = screen.getByText('Communities');
  expect(name.props.numberOfLines).toBe(1);
  expect(name.props.adjustsFontSizeToFit).toBe(true);
});

it('a community without a picture has a light top, so no grey strip shows behind the clock', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}><ConfirmProvider><CommunityScreen slug="runners" /></ConfirmProvider></QueryClientProvider>);
  const top = StyleSheet.flatten((await screen.findByTestId('community-cover')).props.style);
  expect(top.backgroundColor).toBe(buildTheme().colors.surfaceRaised);
  client.clear();
});
