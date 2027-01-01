import { localToUtc } from '@enhakkore/shared';

/**
 * One clock for when things happen: Tanzania time, as in the app and on Explore, whatever the visitor's
 * device is set to. Times typed in the vote form are read on the same clock, so 20:00 stays 20:00.
 */
export const PLACE_ZONE = 'Africa/Dar_es_Salaam';

/** "2026-12-20" in Tanzania for an instant. */
export const placeDay = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: PLACE_ZONE });
/** "18:30" in Tanzania for an instant. */
export const placeClock = (x: Date) => x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: PLACE_ZONE });
/** A day and time in Tanzania → the instant. */
export const placeInstant = (day: string, time: string) => localToUtc(`${day}T${time}`, PLACE_ZONE) ?? new Date(NaN);

const said = (options: Intl.DateTimeFormatOptions) => (iso: string) => new Date(iso).toLocaleString('en-GB', { ...options, hour: '2-digit', minute: '2-digit', timeZone: PLACE_ZONE });
export const voteTime = said({ weekday: 'short', day: 'numeric', month: 'long' });
export const voteShort = said({ day: 'numeric', month: 'short' });
export const voteLong = said({ weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
export const passTime = said({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** A typed day and time, and the day and time shown in the form for an instant. */
export const splitPlace = (iso: string) => ({ d: placeDay(new Date(iso)), t: placeClock(new Date(iso)) });
/** Eight in the evening, a week from today. */
export const weekOn = (now = new Date()) => ({ d: placeDay(new Date(now.getTime() + 7 * 86_400_000)), t: '20:00' });
