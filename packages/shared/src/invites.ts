/**
 * Invitations. Everything a person can be invited to has one address, `/invite/<kind>/<slug>`,
 * and it always opens the invitation card first, on the website and in the app, signed in or not.
 * The card decides nothing: the server checks every code, age, place and block when someone joins.
 */
export const INVITE_KINDS = ['activity', 'event', 'community', 'night', 'guild'] as const;
export type InviteKind = (typeof INVITE_KINDS)[number];
export interface InviteTarget {
  kind: InviteKind;
  slug: string;
  /** The code that came with a private invitation, or null. */
  code: string | null;
}

/** Where each kind's own page is on the website. */
const PAGES: Record<InviteKind, string> = {
  activity: '/activities',
  event: '/events',
  community: '/experiences/communities',
  night: '/experiences/nightlife',
  guild: '/experiences/gaming/groups',
};
const SLUG = /^(?!\.{1,2}$)[A-Za-z0-9._~-]{1,120}$/;
const CODE = /^[A-Za-z0-9_-]{4,100}$/;

function codeIn(search: string): string | null {
  const q = new URLSearchParams(search);
  const raw = (q.get('invite') ?? q.get('code') ?? '').trim();
  return CODE.test(raw) ? raw : null;
}

export function isInviteKind(value: string): value is InviteKind {
  return (INVITE_KINDS as readonly string[]).includes(value);
}

/** Reads an invitation from its parts (a page's address), or null when they cannot be one. */
export function inviteTarget(kind: string, slug: string, search = ''): InviteTarget | null {
  return isInviteKind(kind) && SLUG.test(slug) ? { kind, slug, code: codeIn(search) } : null;
}

/** The invitation's own address, with its code kept. */
export function invitePath({ kind, slug, code }: { kind: InviteKind; slug: string; code?: string | null }): string {
  return `/invite/${kind}/${slug}${code ? `?invite=${encodeURIComponent(code)}` : ''}`;
}

/**
 * The page the invitation is about. A code stays with it, marked as seen, because older links to a
 * page with a code are sent to the card first (apps/web/next.config.ts).
 */
export function invitedPage({ kind, slug, code }: InviteTarget): string {
  return `${PAGES[kind]}/${slug}${code ? `?${kind === 'night' ? 'code' : 'invite'}=${encodeURIComponent(code)}&seen=1` : ''}`;
}

/**
 * The invitation in any Enhakkore path: an invitation address, or the page of something people are
 * invited to (what older links and "invited you" notifications hold). Null for every other path.
 */
export function inviteFrom(path: string): InviteTarget | null {
  const [before = '', search = ''] = path.split('#')[0]!.split('?');
  const clean = before.replace(/\/+$/, '');
  const own = /^\/invite\/([^/]+)\/([^/]+)$/.exec(clean);
  if (own) return inviteTarget(own[1]!, own[2]!, search);
  for (const kind of INVITE_KINDS) {
    const slug = clean.startsWith(`${PAGES[kind]}/`) ? clean.slice(PAGES[kind].length + 1) : '';
    if (slug && !slug.includes('/')) return inviteTarget(kind, slug, search);
  }
  return null;
}

/** A whole link to something people join, as the invitation people should get. Any other link stays as it is. */
export function inviteLink(link: string): string {
  const parts = /^(https?:\/\/[^/?#]+)([^#]*)$/.exec(link);
  const target = parts ? inviteFrom(parts[2]!) : null;
  return target ? `${parts![1]}${invitePath(target)}` : link;
}

/**
 * Where a notification leads. "@amani invited you" and "Invitation: Night Owls" open the card; everything else keeps its link.
 * Only a personal invitation counts: the same type also carries join requests to a group's admins.
 */
export function notificationPath(type: string, title: string, link: string): string {
  if (type !== 'INVITATION' || !/ invited you$|^Invitation: /.test(title)) return link;
  const target = inviteFrom(link);
  return target ? invitePath(target) : link;
}

/* ------------------------------ The card itself ------------------------------ */

export type InviteState =
  /** They can answer now. */
  | 'open'
  /** A private group without a code: its own page takes the password. */
  | 'locked'
  /** They are already in, or run it. */
  | 'in'
  /** They asked, or are on the waiting list. */
  | 'waiting'
  | 'ended'
  | 'cancelled'
  | 'closed';
export type InviteAction = 'join' | 'request' | 'waitlist' | 'going' | 'tickets';
export interface InvitePerson { name: string; picture: string | null }
export interface InviteCard {
  kind: InviteKind;
  title: string;
  picture: string | null;
  startsAt: string | null;
  endsAt: string | null;
  zone: string;
  /** "Every Saturday", when it repeats. */
  repeats: string | null;
  place: string | null;
  /** Who hosts it; for a community, the one it is part of; for a gaming group, the game. */
  host: string | null;
  /** Only the people the server names to this viewer: usually nobody for a signed-out visitor. */
  people: InvitePerson[];
  count: number;
  counts: 'going' | 'members';
  minAge: number | null;
  /** What a place costs, when it is not free. Event tickets have their own prices on the event page. */
  price: { amount: number; currency: string } | null;
  state: InviteState;
  action: InviteAction;
}

const ZONE = 'Africa/Dar_es_Salaam';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Reply = Record<string, any>;
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const joinText = (parts: unknown[]): string | null => [...new Set(parts.map(text).filter(Boolean))].join(', ') || null;
const over = (end: unknown, now: number) => typeof end === 'string' && new Date(end).getTime() < now;
const person = (p: Reply | null | undefined): InvitePerson[] => (p?.name ? [{ name: String(p.name), picture: text(p.avatarUrl) }] : []);

/** What the card reads and what "Join" sends. Events are answered on their own page (tickets), so they send nothing. */
export function inviteCalls({ kind, slug, code }: InviteTarget): { read: string; join: { path: string; body: Record<string, unknown> } | null } {
  const s = encodeURIComponent(slug);
  switch (kind) {
    case 'activity':
      return { read: `/public/activities/${s}`, join: { path: `/community/activities/${s}/join`, body: {} } };
    case 'event':
      return { read: `/public/events/${s}`, join: null };
    case 'community':
      return { read: `/public/xp/communities/${s}`, join: code ? { path: `/community/groups/${s}/join`, body: { invite: code } } : { path: `/community/xp/communities/${s}/join`, body: {} } };
    case 'night':
      return { read: `/public/xp/gatherings/${s}${code ? `?code=${encodeURIComponent(code)}` : ''}`, join: { path: `/community/xp/gatherings/${s}/rsvp`, body: { status: 'GOING', ...(code ? { code } : {}) } } };
    case 'guild':
      return { read: `/public/gaming/groups/${s}`, join: { path: `/gaming/groups/${s}/join`, body: code ? { invite: code } : {} } };
  }
}

/** The card for what the server answered. Nothing is guessed: what is missing stays off the card. */
export function inviteCard(target: InviteTarget, reply: Reply, now = Date.now()): InviteCard {
  const base = { kind: target.kind, startsAt: null, endsAt: null, zone: ZONE, repeats: null, place: null, host: null, people: [] as InvitePerson[], count: 0, minAge: null, price: null };
  switch (target.kind) {
    case 'activity': {
      const a = reply.activity as Reply;
      const mine = reply.viewer as Reply | null;
      const count = Number(reply.approvedCount ?? 0);
      const full = typeof a.capacity === 'number' && a.capacity > 0 && count >= a.capacity;
      const state: InviteState = a.status === 'CANCELLED' ? 'cancelled'
        : a.status === 'COMPLETED' || (!a.recurrence && over(a.endsAt ?? a.startsAt, now)) ? 'ended'
        : mine?.isOrganiser || mine?.requestStatus === 'APPROVED' ? 'in'
        : mine?.requestStatus === 'REQUESTED' || mine?.requestStatus === 'WAITLIST' ? 'waiting'
        : ['PUBLISHED', 'FULL'].includes(a.status) ? 'open' : 'closed';
      return {
        ...base, title: String(a.title), picture: text(a.coverImage), startsAt: text(a.startsAt), endsAt: text(a.endsAt), zone: text(a.timezone) ?? ZONE, repeats: text(a.recurrence),
        place: joinText([a.meetingPoint, a.city?.name, a.country?.name]), host: text(reply.host?.group?.name) ?? text(reply.host?.organiser?.name),
        people: person(reply.host?.organiser), count, price: Number(a.price) > 0 && text(a.currency) ? { amount: Number(a.price), currency: String(a.currency) } : null, counts: 'going', state, action: full ? 'waitlist' : a.joinMode === 'APPROVAL' ? 'request' : 'join',
      };
    }
    case 'event': {
      const e = reply;
      const state: InviteState = e.status === 'CANCELLED' ? 'cancelled' : e.status === 'COMPLETED' || over(e.endsAt ?? e.startsAt, now) ? 'ended' : e.viewer?.isOrganiser || e.viewer?.registration?.status === 'CONFIRMED' ? 'in' : e.status === 'PUBLISHED' ? 'open' : 'closed';
      return {
        ...base, title: String(e.title), picture: text(e.poster) ?? text(e.coverImage), startsAt: text(e.startsAt), endsAt: text(e.endsAt), zone: text(e.timezone) ?? ZONE,
        place: joinText([e.venue, e.city?.name, e.country?.name]), host: e.host === 'ENHAKKORE' ? 'Enhakkore' : text(e.hostName), counts: 'going', minAge: Number(e.minAge) || null, state, action: 'tickets',
      };
    }
    case 'community': {
      const c = reply.community as Reply;
      const mine = reply.viewer as Reply | null;
      const state: InviteState = mine?.isMember ? 'in' : mine?.status === 'PENDING' ? 'waiting' : c.accessType === 'PRIVATE' && !target.code ? 'locked' : 'open';
      return {
        ...base, title: String(c.name), picture: text(c.image) ?? text(c.logo), place: text(c.region) ?? text(c.country), host: text(reply.parent?.name),
        people: ((reply.team ?? []) as Reply[]).flatMap(person), count: Number(c.members ?? 0), counts: 'members', state,
        action: !target.code && (c.accessType === 'APPROVAL' || c.accessType === 'PAID') ? 'request' : 'join',
      };
    }
    case 'night': {
      const g = reply.gathering as Reply;
      const mine = reply.viewer as Reply | null;
      const going = Number(reply.counts?.going ?? 0);
      const state: InviteState = g.status === 'CANCELLED' ? 'cancelled' : over(g.endsAt ?? g.startsAt, now) ? 'ended' : mine?.isHost || mine?.rsvp === 'GOING' ? 'in' : mine?.rsvp === 'REQUESTED' || mine?.rsvp === 'WAITLIST' ? 'waiting' : g.status === 'PUBLISHED' ? 'open' : 'closed';
      const hosted = g.host?.id ? (g.host as Reply) : null;
      return {
        ...base, title: String(g.title), picture: text(g.cover), startsAt: text(g.startsAt), endsAt: text(g.endsAt), place: joinText([g.area, g.city]), host: text(hosted?.name),
        people: [...person(hosted), ...((reply.guests ?? []) as Reply[]).filter((p) => p.id !== hosted?.id).flatMap(person)], count: going, counts: 'going',
        minAge: Number(/\d+/.exec(String(g.ageRestriction ?? ''))?.[0]) || null, state,
        action: typeof g.capacity === 'number' && going >= g.capacity ? 'waitlist' : g.visibility === 'PRIVATE' ? 'request' : 'going',
      };
    }
    case 'guild': {
      const g = reply.group as Reply;
      const mine = reply.viewer as Reply | null;
      const invited = !!target.code || mine?.status === 'INVITED';
      const state: InviteState = mine?.status === 'ACTIVE' ? 'in' : mine?.status === 'PENDING' ? 'waiting' : invited || g.privacy !== 'INVITE' ? 'open' : 'closed';
      return {
        ...base, title: String(g.name), picture: text(g.logoUrl), place: joinText([g.city, g.country]), host: text(g.game),
        people: ((reply.members ?? []) as Reply[]).flatMap(person), count: Number(g.memberCount ?? 0), counts: 'members', state, action: invited || g.joinMode !== 'APPROVAL' ? 'join' : 'request',
      };
    }
  }
}

/** The faces worth drawing: several people, or one with a picture. A lone initial says nothing the host line does not. */
export function inviteFaces(card: InviteCard): InvitePerson[] {
  return card.people.length > 1 || card.people[0]?.picture ? card.people.slice(0, 5) : [];
}

/** What the server said to "Join": in, or received and waiting for somebody. */
export function inviteAnswer(reply: Reply): { state: 'in' | 'waiting'; chatId: string | null; message: string | null } {
  const yes = reply.joined === true || ['APPROVED', 'ACTIVE', 'GOING'].includes(String(reply.status));
  return { state: yes ? 'in' : 'waiting', chatId: yes ? text(reply.chatId) : null, message: text(reply.message) };
}
