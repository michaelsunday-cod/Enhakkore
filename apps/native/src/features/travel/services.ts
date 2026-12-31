import type { IconName } from '@/ui';

/** What a line of "Included" is about, by its own words (English and Swahili). First match wins. */
const SERVICES: [RegExp, IconName][] = [
  [/\b(flight|flights|airfare|ndege)\b/i, 'plane'],
  [/\b(transport|transportation|transfers?|bus|vehicle|usafiri|basi)\b/i, 'map'],
  [/\b(accommodation|hotel|lodge|stay|camp|camping|nights?|malazi|hoteli)\b/i, 'bed-double'],
  [/\b(meals?|breakfast|lunch|dinner|food|drinks?|water|chakula|maji)\b/i, 'utensils'],
  [/\b(fees?|tickets?|entry|entrance|permits?|kiingilio|tiketi)\b/i, 'ticket'],
  [/\b(guides?|leader|host|mwongozo|kiongozi)\b/i, 'users'],
  [/\b(photos?|photography|photographer|picha)\b/i, 'camera'],
  [/\b(insurance|bima)\b/i, 'shield-check'],
];

/** The line icon of an included service; a tick when its words say nothing we know. */
export const serviceIcon = (line: string): IconName => SERVICES.find(([words]) => words.test(line))?.[1] ?? 'check';
