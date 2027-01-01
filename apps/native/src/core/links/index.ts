import { appRouteFor, inviteFrom, invitePath, isEnhakkoreUrl, linkAction } from '@enhakkore/shared';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { ACCOUNT_ROUTES } from './areas/account';
import { GAMING_ROUTES } from './areas/gaming';
import { LISTINGS_ROUTES } from './areas/listings';

/**
 * Links (A7). Website addresses come in from iOS/Android (universal links /
 * App Links) and from taps inside the app. The rules for which address goes
 * where live in packages/shared (appLinks.ts); this file only knows which app
 * screens exist yet.
 *
 * Add a pattern here when its screen is built. Until then, its address opens
 * in the in-app browser, so a link never lands on a blank screen.
 */
export const READY_ROUTES: readonly string[] = ['/', '/invite/:kind/:slug', '/experiences', '/chats', '/travel', '/impact', '/predictions', '/nearby', '/me', '/chats/direct/:id', '/chats/group/:id', '/chats/trip/:id', '/experiences/places/:slug', '/travel/:slug', '/travel/:slug/apply', '/impact/:slug', '/communities/:slug', '/communities/:slug/manage', '/activities/:slug', '/events/:slug', '/members/:username', '/recaps/new', '/recaps/:id', '/study-groups', '/nia', '/nia/history', '/study-groups/:slug', '/predictions/match/:id', '/account/notifications', '/account/profile', '/account/settings', '/account/friends', '/account/trips', '/account/reservations', '/account/requests', '/account/passes', '/account/passes/:reference', '/account/applications/:reference', '/account/scanner', '/gaming', '/gaming/communities', '/gaming/games/:slug', '/legal', '/legal/:doc', '/account/delete', '/host', '/voting/:slug', '/voting/mine/:id', ...ACCOUNT_ROUTES, ...GAMING_ROUTES, ...LISTINGS_ROUTES];

function matches(pattern: string, path: string): boolean {
  const want = pattern.split('/').filter(Boolean);
  const got = path.split('/').filter(Boolean);
  return want.length === got.length && want.every((part, i) => part.startsWith(':') || part === got[i]);
}

export function isReady(route: string): boolean {
  return READY_ROUTES.some((pattern) => matches(pattern, route));
}

/**
 * Friend requests are answered under Chats on the website, and under Friends & followers in the app.
 * Every other notification keeps its link.
 */
export function memberLink(type: string, link: string): string {
  return type === 'FRIEND_REQUEST' && /^\/chats(?=$|[?#])/.test(link) ? '/account/friends?tab=requests' : link;
}

/** Where the in-app-browser fallback screen lives. */
export const OPEN_ROUTE = '/open';

/** The tabs a link may open, by screen (features/chats/InboxScreen.tsx, features/members/data.ts). */
const LINK_TABS: Readonly<Record<string, readonly string[]>> = {
  '/chats': ['personal', 'groups', 'activities', 'requests'],
  '/gaming/me': ['cards', 'guilds', 'tournaments', 'matches', 'competitions', 'sessions'],
  '/account/friends': ['friends', 'requests', 'following', 'followers'],
};

/**
 * The only things kept from a query string: a private activity's address on a recap's link
 * (/recaps/:id?activity=…), which must look like a slug and which the server checks belongs to the
 * recap; and the tab to open, when it is one of the screen's own.
 */
export function keepQuery(route: string, raw: string): string {
  const tabs = LINK_TABS[route];
  if (tabs) {
    const tab = new URLSearchParams(raw.split('#')[0]!.split('?')[1] ?? '').get('tab');
    return tab && tabs.includes(tab) ? `${route}?tab=${tab}` : route;
  }
  // A request to join is answered on the community's manage page, which checks who may open it.
  if (/^\/communities\/[^/?]+$/.test(route) && (/#manage$/.test(raw) || /[?&]requests=1(?=&|#|$)/.test(raw))) return `${route}/manage`;
  if (!/^\/recaps\/[^/?]+$/.test(route) || route === '/recaps/new') return route;
  const activity = new URLSearchParams(raw.split('#')[0]!.split('?')[1] ?? '').get('activity');
  return activity && /^[A-Za-z0-9_-]{1,120}$/.test(activity) ? `${route}?activity=${activity}` : route;
}

/**
 * The invitation card for an address that is one: /invite/… itself, or an older link to a private
 * page with its code. The code is kept; the server checks it when they join. Null for every other address.
 */
export function inviteRoute(raw: string): string | null {
  let path = raw;
  try {
    const url = new URL(raw);
    if (url.protocol === 'enhakkore:') path = `/${url.host}${url.pathname}${url.search}`;
    else if (isEnhakkoreUrl(url)) path = `${url.pathname}${url.search}`;
    else return null;
  } catch {
    if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  }
  const target = inviteFrom(path);
  return target && (target.code || path.startsWith('/invite/')) ? invitePath(target) : null;
}

/**
 * The app path for an address the system hands the app. Anything unknown or
 * unsafe goes to the first screen; nothing else from a query string is trusted.
 */
export function resolveIncoming(raw: string): string {
  const invitation = inviteRoute(raw);
  if (invitation) return invitation;
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  // A plain app path (expo-router passes these for the app's own scheme).
  if (!url) {
    const path = raw.split(/[?#]/)[0] || '/';
    return isReady(path) ? keepQuery(path, raw) : '/';
  }
  if (url.protocol === 'enhakkore:') {
    // enhakkore://chats → "/chats". Any app or website can craft these, so
    // only screens that exist are honoured.
    const path = `/${url.host}${url.pathname}`.replace(/\/+$/, '') || '/';
    return isReady(path) ? keepQuery(path, raw) : '/';
  }
  if (isEnhakkoreUrl(url)) {
    const route = appRouteFor(url);
    // Website pages the app has no screen for open the app's first screen,
    // never the website.
    if (route && isReady(route)) return keepQuery(route, raw);
    return url.pathname.startsWith('/account/chats/open') ? '/chats' : '/';
  }
  return '/';
}

function isEnhakkoreAddress(raw: string): boolean {
  try {
    return isEnhakkoreUrl(new URL(raw));
  } catch {
    return false;
  }
}

export interface Navigator {
  push(href: string): void;
}

/**
 * Opens a link a member tapped, safely:
 * app screens in the app; other web pages in the in-app browser (the address
 * stays visible); phone, email and maps in the phone's own apps; anything
 * else is refused. Returns what was done.
 */
export async function openLink(raw: string, router: Navigator, fallback?: string): Promise<'app' | 'browser' | 'system' | 'refused'> {
  const invitation = /^https:/i.test(raw) ? inviteRoute(raw) : null;
  if (invitation) {
    router.push(invitation);
    return 'app';
  }
  const action = linkAction(raw);
  // Enhakkore's own pages never open the website: the app screen, else the
  // caller's fallback screen, else nothing.
  if (action === 'app' || (action === 'in-app-browser' && isEnhakkoreAddress(raw))) {
    const route = appRouteFor(raw) ?? (/^https:\/\/[^/]+\/account\/chats\/open/i.test(raw) ? '/chats' : null);
    const target = route && isReady(route) ? route : fallback && isReady(fallback) ? fallback : null;
    if (!target) return 'refused';
    router.push(target === route ? keepQuery(route, raw) : target);
    return 'app';
  }
  if (action === 'in-app-browser') {
    await WebBrowser.openBrowserAsync(raw);
    return 'browser';
  }
  if (action === 'system') {
    await Linking.openURL(raw);
    return 'system';
  }
  return 'refused';
}
