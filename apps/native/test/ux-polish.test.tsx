/*
 * Buttons that fit their words, a themed menu in place of the grey system
 * pop-up, the member profile as one card, and Settings in groups.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert, StyleSheet, View } from 'react-native';
import { initI18n } from '@/core/i18n';
import { ActionSheet } from '../src/ui/ActionSheet';
import { Button } from '../src/ui/Button';
import { ConfirmProvider } from '../src/ui/useConfirm';
import { MemberScreen } from '../src/features/members/MemberScreen';
import { SettingsScreen } from '../src/features/settings/SettingsScreen';
import { render } from './midnight';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined), impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() };
  return { router, useRouter: () => router };
});
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { id: 'me' } }) }));
jest.mock('@/core/session/tokenStore', () => ({ tokenStore: { get: async () => 'session-token', set: jest.fn() } }));
jest.mock('../src/features/recaps/RecapsSection', () => ({ RecapsSection: () => null }));

const mockBlock = jest.fn(async () => undefined);
jest.mock('@/core/api', () => ({
  api: {
    settings: {
      privacy: async () => ({ readReceipts: true, friendLocation: false }),
      blocked: async () => [],
      devices: async () => ({ items: [] }),
      setPrivacy: jest.fn(),
      unblock: jest.fn(),
      signOutDevice: jest.fn(),
    },
    members: {
      card: async () => ({ id: 'u2', username: 'skade', name: 'Skade', avatarUrl: null, coverUrl: null, headline: null, bio: 'Runs on Sundays.', interests: ['Running'], city: 'Arusha', country: 'Tanzania', memberSince: '2025-03-01T00:00:00.000Z' }),
      byId: jest.fn(),
      relationship: async () => ({ following: true, followsYou: true, friend: true, friendRequest: null, canMessage: true, conversation: null, blocked: false }),
      follow: jest.fn(),
      unfollow: jest.fn(),
      addFriend: jest.fn(),
      acceptFriend: jest.fn(),
    },
    chats: { block: (...a: unknown[]) => mockBlock(...(a as [])) },
  },
}));

beforeAll(() => initI18n('en'));

const withQueries = (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ConfirmProvider>{ui}</ConfirmProvider>
    </QueryClientProvider>,
  );
};

describe('buttons fit their words', () => {
  test('a label stays on one line and shrinks a little before it would wrap', async () => {
    await render(<Button label="You're hosting this one" full={false} />);
    const label = screen.getByText("You're hosting this one");
    expect(label).toHaveProp('numberOfLines', 1);
    expect(label).toHaveProp('adjustsFontSizeToFit', true);
  });

  test('grow: buttons in a row share it equally', async () => {
    await render(
      <View style={{ flexDirection: 'row' }}>
        <Button label="Message" grow testID="a" />
        <Button label="Following" grow variant="secondary" testID="b" />
      </View>,
    );
    for (const id of ['a', 'b']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
      expect(style.flex).toBe(1);
      expect(style.minWidth).toBe(0);
    }
  });
});

describe('themed menu (ActionSheet)', () => {
  test('lists the choices, marks the harmful ones, closes first and then acts', async () => {
    const order: string[] = [];
    const onClose = jest.fn(() => order.push('close'));
    const report = jest.fn(() => order.push('report'));
    await render(<ActionSheet visible title="Skade" onClose={onClose} actions={[{ key: 'report', label: 'Report Skade', icon: 'flag', danger: true, onPress: report }]} />);
    expect(screen.getByText('Skade')).toBeTruthy();
    await fireEvent.press(screen.getByText('Report Skade'));
    expect(order).toEqual(['close', 'report']);
  });
});

describe('member profile as a card', () => {
  test('a private profile gives the name, the actions and one line that says how to see more', async () => {
    const members = jest.requireMock('@/core/api').api.members;
    jest.spyOn(members, 'card').mockResolvedValueOnce({ id: 'u3', username: 'tatu', name: 'Tatu', avatarUrl: null, coverImage: null, headline: null, bio: null, interests: [], city: null, country: null, memberSince: null, private: true });
    jest.spyOn(members, 'relationship').mockResolvedValueOnce({ following: false, followsYou: false, friend: false, friendRequest: null, canMessage: false, conversation: null, blocked: false });
    await withQueries(<MemberScreen username="tatu" />);
    expect(await screen.findByTestId('member-private')).toBeTruthy();
    expect(await screen.findByTestId('member-follow')).toBeTruthy();
    expect(screen.getByTestId('member-friend')).toBeTruthy();
    expect(screen.queryByTestId('member-message')).toBeNull();
    expect(screen.queryByText(/members who follow you back/)).toBeNull();
    expect(screen.queryByText(/Member since/)).toBeNull();
  });

  test('identity and actions sit in one card; actions on one row; Block and Report live in the menu', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await withQueries(<MemberScreen username="skade" />);
    const card = await screen.findByTestId('member-card');
    expect(within(card).getByText('Skade')).toBeTruthy();
    expect(within(card).getByText('skade')).toBeTruthy();
    expect(within(card).getByText('Runs on Sundays.')).toBeTruthy();
    const row = await within(card).findByTestId('member-actions');
    expect(within(row).getByTestId('member-message')).toBeTruthy();
    expect(within(row).getByTestId('member-follow')).toBeTruthy();
    expect(within(row).getByTestId('member-friend')).toBeTruthy();
    // No loose red links on the page any more.
    expect(screen.queryByText('Block skade')).toBeNull();

    await fireEvent.press(screen.getByTestId('member-menu'));
    await fireEvent.press(await screen.findByText('Block skade'));
    // A themed confirm (not the grey system alert) asks first; nothing happens until yes.
    expect(alert).not.toHaveBeenCalled();
    expect(mockBlock).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByTestId('confirm-ok'));
    await waitFor(() => expect(mockBlock).toHaveBeenCalledWith('u2'));
  });
});

describe('settings in groups', () => {
  test('four labelled groups, in order', async () => {
    await withQueries(<SettingsScreen />);
    const groups = ['look', 'safety', 'signin', 'about'].map((k) => screen.getByTestId(`settings-group-${k}`));
    expect(groups.map((g) => within(g).getAllByRole('header')[0].props.children)).toEqual(['Look and feel', 'Privacy and safety', 'Sign-in and devices', 'About']);
    expect(within(groups[2]).getByTestId('settings-change-password')).toBeTruthy();
    expect(within(groups[3]).getByTestId('settings-version')).toBeTruthy();
  });
});
