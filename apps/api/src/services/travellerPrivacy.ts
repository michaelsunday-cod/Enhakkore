import type { TravellerBadge } from '@enhakkore/shared';
import { type ViewerGroup, appearsTo, isUnder18 } from './ageSafety';
import { locationShown } from './social';

/**
 * How a traveller or reviewer appears on public trip and place pages (age safety and location privacy).
 *
 *  - Someone under 18 is not named to a visitor without an account: null for lists that can omit them, or
 *    an anonymous "Traveller" with no id, picture or country.
 *  - A hidden profile is anonymised the same way.
 *  - The country is shown only when the member's location setting allows this audience, and never for someone
 *    under 18 (their profile is private: name and photo only).
 */
export type TravellerUser = { id: string; name: string; avatarUrl: string | null; country: string | null; dateOfBirth: Date | null; profileVisibility: string; profileFields: string | null };

export const ANONYMOUS_TRAVELLER: TravellerBadge = { id: '', name: 'Traveller', avatarUrl: null, country: null };

export function travellerBadgeFor(user: TravellerUser, viewer: { id: string | null; group: ViewerGroup; seesAll?: boolean }): TravellerBadge | null {
  if (viewer.seesAll || user.id === viewer.id) return { id: user.id, name: user.name, avatarUrl: user.avatarUrl, country: user.country };
  if (!appearsTo(viewer.group, user.dateOfBirth)) return null;
  if (user.profileVisibility === 'HIDDEN') return ANONYMOUS_TRAVELLER;
  return { id: user.id, name: user.name, avatarUrl: user.avatarUrl, country: !isUnder18(user.dateOfBirth) && locationShown(user, viewer.id ? 'MEMBERS' : 'PUBLIC') ? user.country : null };
}

/**
 * The author of a trip review. Reviews are public, so they always have an author, but whoever wrote one
 * has travelled: a signed-out visitor gets a first name and picture only (as on place pages), never the
 * full name or an id that leads to the account.
 */
export function reviewerBadgeFor(user: TravellerUser, viewer: { id: string | null; group: ViewerGroup; seesAll?: boolean }): TravellerBadge {
  const badge = travellerBadgeFor(user, viewer) ?? ANONYMOUS_TRAVELLER;
  return viewer.id || !badge.id ? badge : { ...badge, id: '', name: badge.name.split(' ')[0]! };
}

export const TRAVELLER_SELECT = { id: true, name: true, avatarUrl: true, country: true, dateOfBirth: true, profileVisibility: true, profileFields: true } as const;
