import { LARGE_ACTIVITY } from './hosting';
import { TRIP_STAGE_LABELS } from './platform';

/**
 * Small rules behind website pages, kept free of React and the browser so the
 * shared test suite can run them.
 */

/* ------------------------- Joining private communities ------------------------- */

/** The invitation token in a page's address (`?invite=…`), or null when there is none or it cannot be one. */
export function inviteTokenFrom(search: string): string | null {
  const raw = new URLSearchParams(search).get('invite')?.trim() ?? '';
  return /^[A-Za-z0-9_-]{8,100}$/.test(raw) ? raw : null;
}

/** A community's address, with the invitation kept so it survives signing in or creating an account. */
export function communityPath(slug: string, invite: string | null = null): string {
  return `/experiences/communities/${slug}${invite ? `?invite=${invite}` : ''}`;
}

/* ------------------------------ Activity review -------------------------------- */

/** How member activities are published. The server's rule is hostDecision (hosting.ts); this only describes it. */
export const ACTIVITY_REVIEW_SUMMARY = `Free activities for up to ${LARGE_ACTIVITY} people usually go live straight away. Paid or larger ones, and some categories, are checked by the Enhakkore team first.`;

/* --------------------------------- Trip status --------------------------------- */

/** Stages that invite people to register; the others describe a trip whichever way its dates stand. */
const REGISTERING = ['REGISTRATION_OPEN', 'MINIMUM_NOT_REACHED', 'MINIMUM_REACHED'];

/** The stage as shown: "Registration open" only while a departure still takes applications. */
export function tripStageLabel(stage: string | null | undefined, departures: { bookable: boolean }[]): string | null {
  if (!stage) return null;
  if (REGISTERING.includes(stage) && departures.length > 0 && !departures.some((d) => d.bookable)) return 'Registration closed';
  return TRIP_STAGE_LABELS[stage] ?? stage;
}

/* ------------------------------- Opening a chat -------------------------------- */

export interface ChatProblem {
  title: string;
  body: string;
  /** Trying again can help (a connection or server problem), unlike a refusal. */
  retry: boolean;
}

/**
 * What to show when a chat does not open. `status` is the server's answer, or
 * null when it could not be reached. No access and no such chat read the same,
 * so the page never tells an outsider that a private chat exists. `message` is
 * the server's own reason; it is shown for a 403 only, where the server gives
 * outsiders one fixed sentence and members the reason that concerns them.
 */
export function chatProblem(status: number | null, message = ''): ChatProblem {
  if (status === 401) return { title: 'Sign in to open this chat', body: 'Your session has ended. Sign in again, then open the chat.', retry: false };
  if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    if (status === 403 && message) return { title: 'This chat is not available', body: message, retry: false };
    return { title: 'This chat is not available', body: 'The link may be wrong or out of date, or the chat is only for its members. If you were invited, ask the person who shared it for a new invitation.', retry: false };
  }
  return { title: 'We could not open this chat', body: 'Check your connection and try again.', retry: true };
}

/* ------------------------------ Floating button -------------------------------- */

export interface Point { x: number; y: number }
export interface FloatingArea {
  width: number;
  height: number;
  /** The floating button's own size, and its distance from the sides. */
  size: number;
  margin: number;
  /** Always kept clear at the top and bottom (headers, bottom navigation). */
  top: number;
  bottom: number;
  /** Top edge of each action bar pinned near the bottom of the screen now. */
  barTops: number[];
}

/** Space kept between a pinned action bar and the floating button above it. */
const BAR_GAP = 12;

/** Room to keep clear at the bottom: the usual reserve, or up to the top of the highest pinned action bar. */
export function floatingReserve(area: Pick<FloatingArea, 'height' | 'bottom' | 'barTops'>): number {
  // A bar in the upper half is not a bottom bar; ignoring it keeps the button on screen.
  return area.barTops.filter((top) => top > area.height / 2 && top < area.height).reduce((room, top) => Math.max(room, area.height - top + BAR_GAP), area.bottom);
}

/** The nearest place to `pos` that is on screen and clear of everything pinned there. */
export function placeFloating(pos: Point, area: FloatingArea): Point {
  const maxX = Math.max(area.margin, area.width - area.size - area.margin);
  const maxY = Math.max(area.top, area.height - area.size - floatingReserve(area));
  return { x: Math.min(Math.max(area.margin, pos.x), maxX), y: Math.min(Math.max(area.top, pos.y), maxY) };
}
