import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '../api';
import { APP_VERSION } from '../config/env';
import { currentLanguage, i18n } from '../i18n';
import { getStore } from '../storage/store';
import { ANDROID_CHANNEL } from './route';

/**
 * Phone notifications. The server already sends them (Firebase for Android,
 * Apple directly for iPhone); this registers the phone so it can receive them.
 *
 * - Permission is only asked when the member turns notifications on in
 *   context (Notifications settings, or the card in Chats), never at launch.
 * - The phone's token is sent to POST /me/devices and removed on sign-out.
 * - Until the owner adds the Firebase settings to the Android build, Android
 *   cannot get a token: the app says so and keeps working without push.
 */

const TOKEN_KEY = 'enhakkore.push.token';
const ASKED_KEY = 'enhakkore.push.asked';

export type PushResult = 'enabled' | 'denied' | 'unavailable';

export const pushSupported = Platform.OS === 'ios' || Platform.OS === 'android';

export async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
    name: i18n.t('push.channel'),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  if (!pushSupported) return 'denied';
  const p = await Notifications.getPermissionsAsync();
  if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

/** Whether the member was already asked from the Chats card (so it is not shown again). */
export function pushAsked(): boolean {
  try {
    return getStore().getString(ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPushAsked(): void {
  try {
    getStore().set(ASKED_KEY, '1');
  } catch {
    /* not important */
  }
}

const SENT_KEY = 'enhakkore.push.sent';
/**
 * The server's copy is refreshed when the app opens or comes back, at most this often. Signing
 * another device out removes the records of every phone of that kind, so a phone that is still
 * signed in has to put its own back soon after.
 */
const RESEND_AFTER_MS = 10 * 60 * 1000;
let inFlight: Promise<PushResult> | null = null;

/** Whether this token was already sent to the server recently. */
function recentlySent(token: string): boolean {
  try {
    const store = getStore();
    const sentAt = Number(store.getString(SENT_KEY) ?? 0);
    return store.getString(TOKEN_KEY) === token && Date.now() - sentAt < RESEND_AFTER_MS;
  } catch {
    return false;
  }
}

/**
 * Sends one token to the server. Never asks the phone for its token: on Android,
 * asking for the token also announces it as "new", which would call this again.
 */
export async function sendToken(token: string, force = false): Promise<PushResult> {
  if (!token) return 'unavailable';
  if (!force && recentlySent(token)) return 'enabled';
  await api.me.registerDevice(token, Platform.OS === 'ios' ? 'IOS' : 'ANDROID', { locale: currentLanguage(), appVersion: APP_VERSION });
  const old = getStore().getString(TOKEN_KEY);
  getStore().set(TOKEN_KEY, token);
  getStore().set(SENT_KEY, String(Date.now()));
  if (old && old !== token) await api.me.removeDevice(old).catch(() => undefined);
  return 'enabled';
}

async function register(force = false): Promise<PushResult> {
  // One at a time: overlapping calls share the same answer.
  if (inFlight) return inFlight;
  inFlight = (async () => {
    await ensureChannel();
    let token: string;
    try {
      token = (await Notifications.getDevicePushTokenAsync()).data as string;
    } catch {
      return 'unavailable' as const;
    }
    return sendToken(token, force);
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Ask (in context) and register. */
export async function enablePush(): Promise<PushResult> {
  if (!pushSupported) return 'unavailable';
  markPushAsked();
  await ensureChannel();
  const current = await Notifications.getPermissionsAsync();
  const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return 'denied';
  return register(true);
}

/** On each start while signed in: keep the server's copy of the token current, without asking. */
export async function syncPush(): Promise<void> {
  if (!pushSupported) return;
  if ((await pushPermission()) !== 'granted') return;
  await register().catch(() => undefined);
}

/** This phone's notification token, when it is registered. */
export function pushToken(): string | null {
  try {
    return getStore().getString(TOKEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export const hasPushToken = (): boolean => pushToken() !== null;

function forgetRegistration(): void {
  try {
    getStore().remove(TOKEN_KEY);
    getStore().remove(SENT_KEY);
  } catch {
    /* already gone */
  }
}

/**
 * Stop notifications to this phone (before signing out, or when the member switches them off here).
 * False when the server could not be told.
 */
export async function disablePushHere(): Promise<boolean> {
  const token = pushToken();
  if (!token) return true;
  const told = await api.me.removeDevice(token).then(
    () => true,
    () => false,
  );
  forgetRegistration();
  return told;
}

/**
 * The session is over, also when the server ended it and the phone may no longer ask it for
 * anything. Forgets the registration, so the next member's phone is registered at once, and gives
 * the token up on the phone itself, so nothing meant for the last member is shown.
 */
export async function endPushHere(hadToken = hasPushToken()): Promise<void> {
  forgetRegistration();
  if (!pushSupported || !hadToken) return;
  await Notifications.unregisterForNotificationsAsync().catch(() => undefined);
}

/** When the app comes back to the front. Only a phone that is registered: one switched off here stays off. */
export async function refreshPush(): Promise<void> {
  if (hasPushToken()) await syncPush();
}

/** After this phone signed other devices out or changed the password: the server dropped this phone's record too. */
export async function restorePush(): Promise<void> {
  if (!hasPushToken()) return;
  try {
    getStore().remove(SENT_KEY);
  } catch {
    /* sent again at the next refresh */
  }
  await syncPush();
}
