import { ApiError } from '@enhakkore/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from '../api';

/**
 * Sign-outs the server has not heard about yet. Signing out with no internet clears the phone at
 * once, but the session (and its notifications) would stay alive on the server. What is needed to
 * finish it is kept in the Keychain / Keystore, never in ordinary storage, and deleted as soon as
 * the server has answered. Each one is finished with its own token, so it can never touch a member
 * who signed in on this phone afterwards.
 */
interface Pending {
  /** The session that was signed out. */
  session: string;
  /** This phone's notification token while that member was signed in. */
  device: string | null;
}

const KEY = 'enhakkore.pending-sign-out';
/** Secure storage holds small values only. */
const MOST = 3;
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// One change at a time, so two sign-outs close together cannot overwrite each other.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = turn.then(work, work);
  turn = next.catch(() => undefined);
  return next;
}

async function read(): Promise<Pending[]> {
  if (Platform.OS === 'web') return [];
  try {
    const list: unknown = JSON.parse((await SecureStore.getItemAsync(KEY, options)) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is Pending => typeof x?.session === 'string') : [];
  } catch {
    return [];
  }
}

async function write(list: Pending[]): Promise<void> {
  if (Platform.OS === 'web') return;
  if (list.length > 0) await SecureStore.setItemAsync(KEY, JSON.stringify(list), options);
  else await SecureStore.deleteItemAsync(KEY, options);
}

/** Written before the phone is cleared, so closing the app half way loses nothing. */
export const keepSignOut = (session: string, device: string | null) =>
  inTurn(async () => write([...(await read()).filter((x) => x.session !== session), { session, device }].slice(-MOST)));

export const dropSignOut = (session: string) => inTurn(async () => write((await read()).filter((x) => x.session !== session)));

/** The server has given its final answer: done, or this session had already ended. */
export function answered(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}

let finishing: Promise<void> | null = null;

/** Tells the server about every sign-out it missed. Called when the app opens, comes back, or is online again. */
export function finishSignOuts(): Promise<void> {
  finishing ??= (async () => {
    for (const { session, device } of await inTurn(read)) {
      try {
        // The phone first: once the session is gone it can no longer remove its own record.
        if (device) await api.me.removeDevice(device, session);
        await api.auth.logout(session);
        await dropSignOut(session);
      } catch (error) {
        if (answered(error)) await dropSignOut(session).catch(() => undefined);
      }
    }
  })()
    .catch(() => undefined)
    .finally(() => {
      finishing = null;
    });
  return finishing;
}
