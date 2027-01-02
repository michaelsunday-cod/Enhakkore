import { ADULT_AGE, ageFrom } from '@enhakkore/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { CELL_M, fuzzyDistanceM, type PositionGroup } from './locationPrivacy';

/** True when either member blocked the other. */
export async function blockedEither(a: string, b: string) {
  const row = await prisma.block.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] }, select: { id: true } });
  return !!row;
}

/** Whether `blockerId` has blocked `userId` (one direction only). */
export async function blockedBy(blockerId: string, userId: string) {
  return !!(await prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId, blockedId: userId } }, select: { id: true } }));
}

/** The people this member blocked: what they write in shared chats is not shown to them. */
export async function blockedIds(viewerId: string): Promise<string[]> {
  return (await prisma.block.findMany({ where: { blockerId: viewerId }, select: { blockedId: true } })).map((row) => row.blockedId);
}

/** Community announcements the viewer may see: none written by someone they blocked. */
export async function announcementsFor(viewerId: string | null | undefined): Promise<Prisma.CommunityAnnouncementWhereInput> {
  const blocked = viewerId ? await blockedIds(viewerId) : [];
  // Older announcements have no author on record; those stay.
  return blocked.length ? { OR: [{ authorId: null }, { authorId: { notIn: blocked } }] } : {};
}

/** Everyone the member blocked or who blocked them. */
export async function blockedSet(userId: string) {
  const rows = await prisma.block.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true } });
  return new Set(rows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId)));
}

export async function areFriends(a: string, b: string) {
  const row = await prisma.connection.findFirst({
    where: { status: 'ACCEPTED', OR: [{ requesterId: a, addresseeId: b }, { requesterId: b, addresseeId: a }] },
    select: { id: true },
  });
  return !!row;
}

/**
 * Ends a friendship or takes back a request, for either of the two. A request the other person declined stays
 * on record when its sender cancels it, so it cannot be asked again before its 30 days are over. The sender
 * gets the same answer as for any cancel: they are never told it was declined.
 */
export async function endConnection(id: string, userId: string): Promise<boolean> {
  const row = await prisma.connection.findUnique({ where: { id }, select: { requesterId: true, addresseeId: true } });
  if (!row || (row.requesterId !== userId && row.addresseeId !== userId)) return false;
  // The condition is part of the delete, so a decline that lands at the same moment is kept too.
  await prisma.connection.deleteMany({ where: { id, NOT: { requesterId: userId, status: 'DECLINED' } } });
  return true;
}

/** A block ends any friendship or open request between the two. A declined one stays on record, as above. */
export async function endConnectionsBetween(a: string, b: string) {
  await prisma.connection.deleteMany({ where: { status: { not: 'DECLINED' }, OR: [{ requesterId: a, addresseeId: b }, { requesterId: b, addresseeId: a }] } });
}

export async function friendIds(userId: string) {
  const rows = await prisma.connection.findMany({
    where: { status: 'ACCEPTED', OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: { requesterId: true, addresseeId: true },
  });
  return rows.map((row) => (row.requesterId === userId ? row.addresseeId : row.requesterId));
}

export async function mutualFollow(a: string, b: string) {
  const count = await prisma.follow.count({ where: { OR: [{ followerId: a, followingId: b }, { followerId: b, followingId: a }] } });
  return count === 2;
}

/** Unknown age counts as not an adult for features that need one (nearby discovery). */
export function isAdult(dateOfBirth: Date | null | undefined) {
  const age = ageFrom(dateOfBirth ?? null);
  return age !== null && age >= ADULT_AGE;
}
export function isMinor(dateOfBirth: Date | null | undefined) {
  const age = ageFrom(dateOfBirth ?? null);
  return age !== null && age < ADULT_AGE;
}

/** Snaps a position to the member's grid cell (about 500 m for 16+, 1.5 km otherwise). Exact GPS is never stored. */
export { snapFor as toGrid } from './locationPrivacy';

/** Profile "location" (city and country) shown only when the member did not make it private. */
export function locationShown(user: { profileFields?: string | null }, audience: 'MEMBERS' | 'PUBLIC' = 'MEMBERS') {
  let level = 'MEMBERS';
  try {
    const parsed = JSON.parse(user.profileFields || '{}');
    if (parsed && typeof parsed === 'object' && typeof parsed.location === 'string') level = parsed.location;
  } catch {
    /* default */
  }
  return level === 'PUBLIC' || (level === 'MEMBERS' && audience === 'MEMBERS');
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** A distance band — never an exact figure. */
export function distanceBand(km: number) {
  if (km < 1) return 'Under 1 km';
  if (km < 2) return '1–2 km';
  if (km < 5) return '2–5 km';
  if (km < 20) return '5–20 km';
  return 'More than 20 km';
}

/**
 * The distance band two members see for each other from their stored
 * approximate (snapped) positions: measured between cell centres with a
 * stable per-pair daily offset, using the coarser grid of the two. Under-16
 * pairs only ever get "Within 2 km" (or nothing).
 */
export function approxBand(a: { id: string; lat: number; lng: number; group: PositionGroup }, b: { id: string; lat: number; lng: number; group: PositionGroup }, purpose: string) {
  const cell = Math.max(CELL_M[a.group], CELL_M[b.group]);
  const km = fuzzyDistanceM(a, b, cell, purpose) / 1000;
  if (a.group === 'UNDER16' || b.group === 'UNDER16') return { km, band: km <= 2 ? 'Within 2 km' : null };
  return { km, band: distanceBand(km) };
}

/** Order of the bands, for sorting lists without exposing distances. */
export const BAND_ORDER = ['Within 2 km', 'Under 1 km', '1–2 km', '2–5 km', '5–20 km', 'More than 20 km'];

/** A recent position: approximate locations older than this are ignored. */
export const LOCATION_FRESH_MS = 2 * 60 * 60 * 1000;

export const PUBLIC_MEMBER = { id: true, name: true, username: true, avatarUrl: true, city: true, country: true, headline: true } as const;
