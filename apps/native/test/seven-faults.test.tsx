import { ApiError } from '@enhakkore/api-client';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform, Text } from 'react-native';
import appConfig from '../app.config';
import { api, client } from '@/core/api';
import { sendToken } from '@/core/push';
import { SessionProvider, useSession } from '@/core/session/SessionProvider';
import { tokenStore } from '@/core/session/tokenStore';
import { getStore, memoryStore, setStoreForTests } from '@/core/storage/store';
import { recentSearches, rememberSearch } from '@/features/explore/data';
import { readLocalCopy, writeLocalCopy } from '@/features/host/data';

// The client keeps the network function it was made with, so the tests give it one they can change.
const mockFetch = jest.fn();
jest.mock('@enhakkore/api-client', () => {
  const real = jest.requireActual('@enhakkore/api-client');
  return { ...real, createClient: (o: object) => real.createClient({ ...o, fetchImpl: (...a: unknown[]) => mockFetch(...a) }) };
});

/**
 * Faults found in the release review of 1 January 2027: what a phone keeps, and who still hears
 * from the server, after a session ends (P1-25, P1-26, P1-59), and the unused Face ID permission (P1-61).
 */
const member = (id: string) => ({ id, name: `Member ${id}`, email: `${id}@example.com`, locale: 'en' });
const auth = (id: string) => ({ token: `${id}.payload.signature`, user: member(id) }) as never;
const PENDING = 'enhakkore.pending-sign-out';
const pending = () => SecureStore.getItemAsync(PENDING);
const offline = () => new ApiError(0, 'network_unreachable', 'Could not reach Enhakkore.');

let session: ReturnType<typeof useSession>;
function Probe() {
  session = useSession();
  return <Text testID="status">{`${session.status}:${session.user?.id ?? '-'}`}</Text>;
}
const shows = (text: string) => waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent(text));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
async function openAs(id: string) {
  await tokenStore.set(`${id}.payload.signature`);
  getStore().set('enhakkore.user', JSON.stringify(member(id)));
  jest.spyOn(api.auth, 'session').mockResolvedValue({ user: member(id) } as never);
  const view = await render(<SessionProvider><Probe /></SessionProvider>);
  await shows(`signedIn:${id}`);
  await settle();
  return view;
}
const listing = (extra = {}) => ({ f: { optionKey: 'running', title: 'Secret plan' }, draftId: null, savedAt: 1, ...extra }) as never;

let register: jest.SpyInstance;
beforeEach(async () => {
  setStoreForTests(memoryStore());
  await SecureStore.deleteItemAsync(PENDING);
  mockFetch.mockReset().mockRejectedValue(new Error('no network in tests'));
  Platform.OS = 'android';
  jest.mocked(Notifications.unregisterForNotificationsAsync)?.mockClear();
  register = jest.spyOn(api.me, 'registerDevice').mockResolvedValue({ ok: true });
  jest.spyOn(api.me, 'removeDevice').mockResolvedValue({ ok: true });
  jest.spyOn(api.auth, 'logout').mockResolvedValue({ ok: true });
});
afterEach(() => jest.restoreAllMocks());

/** The server answers 401 to a signed-in request: the session was ended somewhere else. */
async function endedByServer() {
  mockFetch.mockResolvedValue({ ok: false, status: 401, text: async () => '{"error":{"code":"unauthorized","message":"Session ended"}}' } as never);
  await act(async () => void (await client.get('/me/anything').catch(() => undefined)));
  await shows('signedOut:-');
}

describe('P1-25: the server ends the session', () => {
  test("the last member's notifications stop on the phone, and the next member's start at once", async () => {
    await openAs('first');
    await sendToken('device-token-1');
    expect(register).toHaveBeenCalledTimes(1);
    await endedByServer();
    expect(Notifications.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1);

    jest.spyOn(api.auth, 'login').mockResolvedValue(auth('second'));
    await act(async () => session.signIn('second@example.com', 'x'));
    await sendToken('device-token-1');
    expect(register).toHaveBeenCalledTimes(2);
  });
});

describe('P1-26: nothing personal stays for the next person', () => {
  test('signing out removes recent searches and the unfinished listing', async () => {
    await openAs('first');
    rememberSearch('clinic near me');
    writeLocalCopy(listing());
    await act(async () => session.signOut());
    expect(recentSearches()).toEqual([]);
    expect(readLocalCopy()).toBeNull();
    expect(getStore().getString('host.local.kept')).toBeUndefined();
  });

  test('when the server ends the session, the listing is out of sight and only its writer gets it back', async () => {
    for (const [next, expected] of [['first', 'Secret plan'], ['second', undefined]] as const) {
      const view = await openAs('first');
      writeLocalCopy(listing());
      rememberSearch('clinic near me');
      await endedByServer();
      expect(readLocalCopy()).toBeNull();
      expect(recentSearches()).toEqual([]);
      jest.spyOn(api.auth, 'login').mockResolvedValue(auth(next));
      await act(async () => session.signIn(`${next}@example.com`, 'x'));
      expect(readLocalCopy()?.f.title).toBe(expected);
      expect(getStore().getString('host.local.kept')).toBeUndefined();
      await view.unmount();
      writeLocalCopy(null);
    }
  });
});

describe('P1-59: signing out with no internet', () => {
  test('is finished with its own session when the phone is next opened, the notification record first', async () => {
    const view = await openAs('first');
    await sendToken('device-token-1');
    const removeDevice = jest.spyOn(api.me, 'removeDevice').mockRejectedValue(offline());
    const logout = jest.spyOn(api.auth, 'logout').mockRejectedValue(offline());
    await act(async () => session.signOut());
    await shows('signedOut:-');
    expect(await tokenStore.get()).toBeNull();
    expect(await pending()).toContain('first.payload.signature');
    await view.unmount();

    // Still offline at the next opening: it is kept.
    const again = await render(<SessionProvider><Probe /></SessionProvider>);
    await settle();
    expect(await pending()).toContain('first.payload.signature');
    await again.unmount();

    // Online again, and another member is signed in by now.
    const order: string[] = [];
    removeDevice.mockReset().mockImplementation(async () => (order.push('device'), { ok: true }));
    logout.mockReset().mockImplementation(async () => (order.push('session'), { ok: true }));
    await openAs('second');
    expect(removeDevice).toHaveBeenCalledWith('device-token-1', 'first.payload.signature');
    expect(logout).toHaveBeenCalledWith('first.payload.signature');
    expect(order).toEqual(['device', 'session']);
    expect(await pending()).toBeNull();
    expect(await tokenStore.get()).toBe('second.payload.signature');
  });

  test('with internet nothing is left waiting', async () => {
    await openAs('first');
    await act(async () => session.signOut());
    expect(api.auth.logout).toHaveBeenCalledTimes(1);
    expect(await pending()).toBeNull();
  });

  test('a session the server had already ended is not asked about again', async () => {
    await SecureStore.setItemAsync(PENDING, JSON.stringify([{ session: 'old.a.b', device: null }]));
    jest.spyOn(api.auth, 'logout').mockRejectedValue(new ApiError(401, 'unauthorized', 'Session ended'));
    await openAs('second');
    expect(await pending()).toBeNull();
    expect(screen.getByTestId('status')).toHaveTextContent('signedIn:second');
  });

  test("the earlier session's own token is what the server receives", async () => {
    jest.restoreAllMocks();
    await tokenStore.set('second.payload.signature');
    mockFetch.mockReset().mockResolvedValue({ ok: true, status: 200, text: async () => '{"ok":true}' });
    await api.me.removeDevice('device-token-1', 'first.payload.signature');
    await api.auth.logout('first.payload.signature');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    for (const [, init] of mockFetch.mock.calls) expect((init.headers as Record<string, string>).Authorization).toBe('Bearer first.payload.signature');
  });
});

describe('P1-24, on a phone that stays signed in', () => {
  test('its record is put back after it signs other devices out, and when the app returns to the front', async () => {
    const { refreshPush, restorePush } = require('@/core/push') as typeof import('@/core/push');
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true, canAskAgain: true } as never);
    await refreshPush();
    expect(register).not.toHaveBeenCalled(); // switched off on this phone: it stays off
    await sendToken('device-token-1');
    await restorePush();
    expect(register).toHaveBeenCalledTimes(2);
    await refreshPush();
    expect(register).toHaveBeenCalledTimes(2); // moments later: nothing to do
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000);
    await refreshPush();
    expect(register).toHaveBeenCalledTimes(3);
  });
});

describe('P1-61: no Face ID or fingerprint permission', () => {
  test('neither phone system is asked for it', () => {
    const config = (typeof appConfig === 'function' ? (appConfig as (x: unknown) => unknown)({ config: {} }) : appConfig) as { ios: { infoPlist: Record<string, unknown> }; android: { permissions: string[]; blockedPermissions: string[] }; plugins: unknown[] };
    expect(config.ios.infoPlist).not.toHaveProperty('NSFaceIDUsageDescription');
    expect(config.android.permissions.join()).not.toMatch(/BIOMETRIC|FINGERPRINT/);
    expect(config.android.blockedPermissions).toEqual(expect.arrayContaining(['android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT']));
    expect(JSON.stringify(config.plugins)).not.toContain('expo-local-authentication');
    expect(config.plugins).toContainEqual(['expo-secure-store', { faceIDPermission: false }]);
  });
});
