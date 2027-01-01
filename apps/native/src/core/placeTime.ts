import { localToUtc } from '@enhakkore/shared';

/**
 * One clock for when things happen: Tanzania time, as Explore and the website show it, whatever
 * the phone is set to. Times a host types are read on the same clock, so 18:30 stays 18:30.
 */
export const PLACE_ZONE = 'Africa/Dar_es_Salaam';

/** "2026-12-20" in Tanzania for an instant. */
export const placeDay = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: PLACE_ZONE });
/** "18:30" in Tanzania for an instant. */
export const placeClock = (x: Date) => x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: PLACE_ZONE });
/** A day and time in Tanzania → the instant, or null when they are not real. */
export const placeInstant = (day: string, time: string) => localToUtc(`${day}T${time}`, PLACE_ZONE);
