import type { IconName } from '@/ui';
import type { Destination } from './form';

/** The line icon for each kind of thing to host. A kind the team adds later gets the one for where it is listed. */
const KINDS: Record<string, IconName> = {
  sports: 'dumbbell',
  running: 'dumbbell',
  football: 'trophy',
  basketball: 'trophy',
  tennis: 'trophy',
  hiking: 'mountain',
  cycling: 'navigation',
  creative: 'pencil',
  meetup: 'users',
  nightlife: 'moon',
  conference: 'mic',
  concert: 'ticket',
  official: 'landmark',
  business: 'building-2',
  awards: 'trophy',
  exhibition: 'image',
  'community-event': 'hand-heart',
  'group-trip': 'users',
  safari: 'compass',
  'hiking-trip': 'mountain',
  beach: 'globe',
  cultural: 'landmark',
  adventure: 'map',
};

export function kindIcon(o: { key: string; destination?: Destination | string }): IconName {
  return KINDS[o.key] ?? (o.destination === 'EVENT' ? 'calendar-days' : o.destination === 'TRAVEL' ? 'plane' : 'sparkles');
}
