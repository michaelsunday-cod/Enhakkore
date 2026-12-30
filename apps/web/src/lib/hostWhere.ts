/**
 * The builder's "Where" sheet and its completion rules, kept in step with the app
 * (apps/native/src/features/host/form.ts). Events lead with the venue; trips lead with
 * the meeting point, pick-up points and directions; the rest stays one tap away.
 */
export type HostKind = 'ACTIVITY' | 'EVENT' | 'TRAVEL';
export type WhereField = 'venue' | 'meeting' | 'points' | 'region' | 'directions' | 'private';
export interface WhereValues { venue: string; meetingPoint: string; extraPoints: string[]; region: string; directions: string; privateLocation: string }

const ORDER: Record<HostKind, { first: WhereField[]; later: WhereField[] }> = {
  EVENT: { first: ['venue'], later: ['directions', 'region', 'meeting', 'private', 'points'] },
  TRAVEL: { first: ['meeting', 'points', 'directions'], later: ['venue', 'region', 'private'] },
  ACTIVITY: { first: ['venue', 'meeting'], later: ['directions', 'region', 'points', 'private'] },
};

export function whereFilled(k: WhereField, f: WhereValues): boolean {
  if (k === 'venue') return !!f.venue.trim();
  if (k === 'meeting') return !!f.meetingPoint.trim();
  if (k === 'points') return f.extraPoints.length > 0;
  if (k === 'region') return !!f.region.trim();
  if (k === 'directions') return !!f.directions.trim();
  return !!f.privateLocation.trim();
}

/** Fields shown at once, and those behind "More options". A filled field is never hidden. */
export function whereLayout(kind: HostKind, f?: WhereValues): { first: WhereField[]; later: WhereField[] } {
  const { first, later } = ORDER[kind];
  if (!f) return { first, later };
  const filled = later.filter((k) => whereFilled(k, f));
  return { first: [...first, ...filled], later: later.filter((k) => !filled.includes(k)) };
}

/** The server needs a venue, meeting point or private spot for an in-person listing; a city alone is not a place. */
export function whereComplete(f: WhereValues & { countryId: string; mode: 'IN_PERSON' | 'ONLINE'; onlineDetails: string }, isTrip: boolean): boolean {
  if (!f.countryId) return false;
  if (f.mode === 'ONLINE' && !isTrip) return !!f.onlineDetails.trim();
  return !!(f.venue.trim() || f.meetingPoint.trim() || f.privateLocation.trim());
}

/** Trips are always paid (the server refuses a free trip); other paid listings say how to pay. */
export function joinComplete(f: { paid: boolean; price: string; paymentInstructions: string }, isTrip: boolean): boolean {
  if (isTrip) return f.paid && Number(f.price) > 0;
  return !f.paid || (Number(f.price) > 0 && !!f.paymentInstructions.trim());
}
