/*
 * The end of an action: green and a tick only once the server has confirmed it, grey and a
 * clock while someone still has to answer, and neither when it failed. Checked on the
 * component itself and on real screens (event registration, a private trip request, a receipt).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { ApiError } from '@enhakkore/api-client';
import { initI18n } from '@/core/i18n';
import { EventRegisterSheet } from '@/features/happenings/EventRegisterSheet';
import { PrivateTripScreen } from '@/features/travel/PrivateTripScreen';
import { Finish } from '../src/ui/Finish';
import { Button, buttonLook } from '../src/ui/Button';
import * as motionModule from '../src/ui/motion';
import { buildTheme, ThemeProvider } from '../src/ui/theme';

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}));
const mockPost = jest.fn();
jest.mock('@/core/api', () => ({ client: { get: jest.fn(async () => ({})), post: (...a: unknown[]) => mockPost(...a) }, api: { enquiry: (...a: unknown[]) => mockPost(...a) } }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router };
});
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { name: 'Sample Guest', phone: '+255 700 333 888', email: 'sample@example.test' }, signOut: jest.fn() }) }));

const hidden = { includeHiddenElements: true } as const;
const light = buildTheme('monochrome', 'light');
const dark = buildTheme('monochrome', 'dark');
const fill = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, hidden).props.style).backgroundColor;

beforeAll(() => initI18n('en'));
beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('Finish', () => {
  const primary = { label: 'Done', onPress: jest.fn() };

  test.each([['light', light], ['dark', dark]] as const)('%s: done is a green tick, waiting is a grey clock', async (mode, theme) => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider fixed={{ id: 'monochrome', mode }}>{children}</ThemeProvider>;
    const view = await render(<Finish outcome="done" title="Published" primary={primary} />, { wrapper });
    expect(fill('finish-done')).toBe(theme.colors.success);
    expect(screen.queryByTestId('finish-waiting', hidden)).toBeNull();
    await view.rerender(<Finish outcome="waiting" title="Sent" primary={primary} />);
    expect(fill('finish-waiting')).toBe(theme.colors.surfaceRaised);
    expect(screen.queryByTestId('finish-done', hidden)).toBeNull();
  });

  test('a success tap back from the phone for done, none while waiting', async () => {
    const view = await render(<Finish outcome="waiting" title="Sent" primary={primary} />);
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    await view.unmount();
    await render(<Finish outcome="done" title="Published" primary={primary} />);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
  });

  test('the news is announced once, and the title is a heading', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const view = await render(<Finish outcome="done" title="You’re in" body="Show this at the door." primary={primary} />);
    await view.rerender(<Finish outcome="done" title="You’re in" body="Show this at the door." primary={primary} />);
    expect(say.mock.calls).toEqual([['You’re in. Show this at the door.']]);
    expect(screen.getByRole('header', { name: 'You’re in' })).toBeTruthy();
  });

  test('with Reduce Motion everything is there from the first frame', async () => {
    jest.spyOn(motionModule, 'useReducedMotion').mockReturnValue(true);
    await render(<Finish outcome="done" title="Published" facts={[{ label: 'When', value: 'Saturday' }]} primary={primary} />);
    const mark = StyleSheet.flatten(screen.getByTestId('finish-done', hidden).props.style);
    expect(mark.opacity).toBe(1);
    expect(mark.transform).toEqual([{ scale: 1 }]);
    expect(screen.getByLabelText('When: Saturday')).toBeTruthy();
  });

  test('the next step works at once: nobody waits for the animation', async () => {
    await render(<Finish outcome="done" title="Published" primary={primary} />);
    await fireEvent.press(screen.getByTestId('finish-primary'));
    expect(primary.onPress).toHaveBeenCalledTimes(1);
  });
});

describe('button states', () => {
  test.each([light, dark])('green only for a confirmed state; an action to take is neutral; waiting is grey and readable', (t) => {
    expect(buttonLook(t, 'success').fill).toBe(t.colors.success);
    for (const v of ['primary', 'secondary', 'outline', 'ghost'] as const) expect(Object.values(buttonLook(t, v))).not.toContain(t.colors.success);
    expect(buttonLook(t, 'danger').fill).toBe(t.colors.danger);
    expect(buttonLook(t, 'waiting', { disabled: true })).toMatchObject({ fill: t.colors.surfaceRaised, ink: t.colors.textMuted });
  });
  test('a joined button can still be pressed (to leave)', async () => {
    const press = jest.fn();
    await render(<Button label="Joined" variant="success" onPress={press} />);
    await fireEvent.press(screen.getByLabelText('Joined'));
    expect(press).toHaveBeenCalledTimes(1);
  });
});

const TICKET = (price: number) => ({ id: 't1', name: 'Regular', description: null, price, currency: 'TZS', remaining: null }) as never;
const reply = (over: object) => ({ reference: 'ENH-SAMPLE', status: 'CONFIRMED', amountDue: 0, currency: 'TZS', paymentInstructions: null, paymentMethods: [], ...over });
async function register(price: number, over: Partial<ComponentProps<typeof EventRegisterSheet>> = {}) {
  const props = { visible: true, slug: 'sample', title: 'Sample night', tickets: [TICKET(price)], whatsapp: null, onClose: jest.fn(), onRegistered: jest.fn(), ...over };
  await render(<QueryClientProvider client={new QueryClient()}><EventRegisterSheet {...props} /></QueryClientProvider>);
  return props;
}
const noFinish = () => {
  expect(screen.queryByTestId('event-register-done-done', hidden)).toBeNull();
  expect(screen.queryByTestId('event-register-done-waiting', hidden)).toBeNull();
};

describe('registering for an event', () => {
  test('nothing is celebrated while the server is still answering; then a confirmed place is a tick', async () => {
    let answer!: (v: unknown) => void;
    mockPost.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const props = await register(0);
    await fireEvent.press(screen.getByTestId('event-register-submit'));
    noFinish();
    expect(screen.getByTestId('event-register-submit').props.accessibilityState).toMatchObject({ busy: true });
    expect(props.onRegistered).not.toHaveBeenCalled();
    await waitFor(async () => answer(reply({})));
    expect(await screen.findByTestId('event-register-done-done', hidden)).toBeTruthy();
    expect(screen.getByTestId('event-register-reference')).toHaveTextContent('ENH-SAMPLE');
    expect(screen.getByLabelText('Event: Sample night')).toBeTruthy();
  });

  test('a held paid ticket is a clock, never a tick, and still shows what to pay and how', async () => {
    mockPost.mockResolvedValueOnce(reply({ status: 'PENDING_PAYMENT', amountDue: 10_000, holdExpiresAt: '2026-12-25T11:05:00.000Z', paymentMethods: [{ name: 'Sample money', provider: null, accountName: 'Sample Events', accountNumber: '555 0100', instructions: null }] }));
    await register(10_000);
    await fireEvent.press(screen.getByTestId('event-register-submit'));
    expect(await screen.findByTestId('event-register-done-waiting', hidden)).toBeTruthy();
    expect(screen.queryByTestId('event-register-done-done', hidden)).toBeNull();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('pay-by')).toBeTruthy();
    expect(screen.getByTestId('payment-safety-after')).toBeTruthy();
    expect(screen.getByText('555 0100')).toBeTruthy();
  });

  test('a refusal shows the reason, keeps what was typed and can be tried again', async () => {
    mockPost.mockRejectedValueOnce(new ApiError(409, 'sold_out', 'These tickets have just sold out.'));
    const props = await register(0);
    await fireEvent.changeText(screen.getByDisplayValue('Sample Guest'), 'Sample Two');
    await fireEvent.press(screen.getByTestId('event-register-submit'));
    expect(await screen.findByText('These tickets have just sold out.')).toBeTruthy();
    noFinish();
    expect(props.onRegistered).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Sample Two')).toBeTruthy();
    mockPost.mockResolvedValueOnce(reply({}));
    await fireEvent.press(screen.getByTestId('event-register-submit'));
    expect(await screen.findByTestId('event-register-done-done', hidden)).toBeTruthy();
  });
});

describe('asking for a private trip', () => {
  const show = () => render(<QueryClientProvider client={new QueryClient()}><PrivateTripScreen destination="Zanzibar" /></QueryClientProvider>);

  test('a request that was received waits for an answer: a clock and the reference, no green tick', async () => {
    mockPost.mockResolvedValue({ reference: 'REQ-SAMPLE' });
    await show();
    await fireEvent.press(screen.getByTestId('private-trip-send'));
    expect(await screen.findByTestId('private-trip-done-waiting', hidden)).toBeTruthy();
    expect(screen.queryByTestId('private-trip-done-done', hidden)).toBeNull();
    expect(screen.getByText('REQ-SAMPLE')).toBeTruthy();
  });

  test('with no connection there is no finish screen and the answers stay', async () => {
    mockPost.mockRejectedValue(new TypeError('Network request failed'));
    await show();
    await fireEvent.press(screen.getByTestId('private-trip-send'));
    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(screen.queryByTestId('private-trip-done')).toBeNull();
    expect(screen.getByDisplayValue('Zanzibar')).toBeTruthy();
  });
});
