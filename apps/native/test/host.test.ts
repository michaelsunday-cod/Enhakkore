import { HOST_OPTIONS, type HostContext } from '@enhakkore/shared';
import {
  EMPTY,
  addMinutes,
  chooseKind,
  completion,
  decisionFor,
  draftBody,
  firstGap,
  formFromDraft,
  groupOf,
  nextDays,
  paidRefusal,
  publishBody,
  sessionPreview,
  sheetForError,
  whereLayout,
  type ConfigOption,
  type Form,
} from '../src/features/host/form';

const member: HostContext = { canPublishEvents: false, canPublishActivities: false, verifiedOrganizer: false, approvedOrganiser: false, age: 30 };
const opt = (key: string, extra: Partial<ConfigOption> = {}): ConfigOption => {
  const base = HOST_OPTIONS.find((o) => o.key === key);
  if (!base) throw new Error(`no option ${key}`);
  return { ...base, categoryId: 'cat1', alwaysReviewed: false, fields: [], ...extra };
};

const jog: Form = {
  ...EMPTY,
  optionKey: 'running',
  destination: 'ACTIVITY',
  title: 'Saturday 5 km jog',
  description: 'An easy-paced 5 km jog along the beach for every level.',
  startDate: '2026-12-19',
  startTime: '06:30',
  countryId: 'tz',
  meetingPoint: 'Coco Beach entrance',
};

describe('hosting builder in the app', () => {
  test('kinds fall in the same six groups as the website', () => {
    expect(groupOf({ key: 'running', destination: 'ACTIVITY' })).toBe('sports');
    expect(groupOf({ key: 'basketball', destination: 'ACTIVITY' })).toBe('sports');
    expect(groupOf({ key: 'nightlife', destination: 'ACTIVITY' })).toBe('nightlife');
    expect(groupOf({ key: 'meetup', destination: 'ACTIVITY' })).toBe('meetups');
    expect(groupOf({ key: 'conference', destination: 'EVENT' })).toBe('events');
    expect(groupOf({ key: 'group-trip', destination: 'TRAVEL' })).toBe('travel');
    expect(groupOf({ key: 'c-pottery', destination: 'ACTIVITY' })).toBe('activities');
  });

  test('a complete jog has no gaps and publishes the website body', () => {
    const o = opt('running');
    expect(Object.values(completion(jog, o)).every(Boolean)).toBe(true);
    expect(firstGap(jog, o)).toBeNull();
    const body = publishBody(jog, o, 'Africa/Dar_es_Salaam', 'd1');
    expect(body.draftId).toBe('d1');
    expect(body.schedule.startsAt).toBe('2026-12-19T03:30:00.000Z');
    expect(body.schedule.endsAt).toBe('2026-12-19T05:30:00.000Z');
    expect(body.location).toMatchObject({ countryId: 'tz', meetingPoint: 'Coco Beach entrance', mode: 'IN_PERSON' });
    expect(body.participation).toMatchObject({ price: 0, joinMode: 'OPEN', capacity: null });
    expect(body.trip).toBeUndefined();
    expect(body.acceptedRules).toBe(true);
  });

  test('gaps point at the sheet that fixes them, in order', () => {
    const o = opt('running');
    expect(firstGap({ ...jog, title: 'Jo' }, o)).toMatchObject({ sheet: 'basics', key: 'gapTitle' });
    expect(firstGap({ ...jog, description: 'short' }, o)).toMatchObject({ sheet: 'basics', key: 'gapDescription' });
    expect(firstGap({ ...jog, startDate: '' }, o)).toMatchObject({ sheet: 'when' });
    expect(firstGap({ ...jog, meetingPoint: '' }, o)).toMatchObject({ sheet: 'where', key: 'gapWhere' });
    expect(firstGap({ ...jog, paid: true, price: '5000' }, o)).toMatchObject({ sheet: 'join', key: 'gapPrice' });
    const withField = { ...o, fields: [{ key: 'distance', label: 'Distance', type: 'number' as const, required: true }] };
    expect(firstGap(jog, withField)).toMatchObject({ sheet: 'field:distance', field: 'Distance' });
    expect(firstGap({ ...jog, details: { distance: 5 } }, withField)).toBeNull();
  });

  test('trips need a cover, departures and a destination', () => {
    const trip = opt('group-trip');
    const f: Form = { ...jog, optionKey: 'group-trip', destination: 'TRAVEL', description: 'x'.repeat(90) };
    expect(firstGap(f, trip)).toMatchObject({ sheet: 'media', key: 'gapCover' });
    const g = { ...f, coverImage: 'https://example.com/a.jpg' };
    expect(firstGap(g, trip)).toMatchObject({ sheet: 'trip', key: 'gapDepartures' });
    const h0 = { ...g, departures: [{ startDate: '2027-01-10', endDate: '2027-01-13', capacity: '12' }] };
    // The server refuses a free trip, so the builder asks for the price before Publish.
    expect(firstGap(h0, trip)).toMatchObject({ sheet: 'join', key: 'gapPrice' });
    const h = { ...h0, paid: true, price: '450000' };
    expect(firstGap(h, trip)).toMatchObject({ sheet: 'trip', key: 'gapTrip' });
    const done = { ...h, tripDestinationId: 'dest1' };
    expect(firstGap(done, trip)).toBeNull();
    const body = publishBody(done, trip, 'Africa/Dar_es_Salaam', null);
    expect(body.schedule.type).toBe('MULTI_DAY');
    expect(body.trip?.departures).toHaveLength(1);
    expect(body.trip?.destinationId).toBe('dest1');
  });

  test('the same rules as the server decide review and refusals', () => {
    expect(decisionFor(opt('running'), member, jog)).toEqual({ allowed: true, review: false });
    expect(decisionFor(opt('running'), member, { ...jog, paid: true, price: '5000', capacity: '5000' })).toEqual({ allowed: true, review: false });
    expect(decisionFor(opt('community-event', { alwaysReviewed: true }), member, jog)).toMatchObject({ allowed: true, review: true });
    expect(decisionFor(opt('running', { hosts: 'STAFF' }), member, jog)).toEqual({ allowed: true, review: false });
    expect(decisionFor(opt('community-event', { hosts: 'STAFF' }), member, jog)).toMatchObject({ allowed: false });
    expect(decisionFor(opt('nightlife'), { ...member, age: 16 }, jog)).toMatchObject({ allowed: false });
    expect(decisionFor(opt('group-trip'), member, jog)).toMatchObject({ allowed: false, apply: 'TRAVEL' });
    expect(paidRefusal(opt('conference'), member)).toMatch(/approved organisers/);
    expect(paidRefusal(opt('running'), member)).toBeNull();
  });

  test('choosing a kind keeps the work and respects the team visibility setting', () => {
    const options = [opt('running'), opt('basketball'), opt('conference', { visibility: 'PRIVATE' })];
    const f = { ...jog, details: { distance: 5 }, scheduleType: 'RECURRING' as const };
    const event = chooseKind(f, options[2], options);
    expect(event.title).toBe(jog.title);
    expect(event.destination).toBe('EVENT');
    expect(event.scheduleType).toBe('ONE_TIME');
    expect(event.joinMode).toBe('INVITE');
    const pub = chooseKind({ ...f, joinMode: 'INVITE' }, opt('running', { visibility: 'PUBLIC' }), options);
    expect(pub.joinMode).toBe('OPEN');
  });

  test('Repair 5 (J-7): an event never keeps "You approve each person"; an activity does', () => {
    const options = [opt('running'), opt('conference')];
    const asked = { ...jog, joinMode: 'APPROVAL' as const };
    expect(chooseKind(asked, options[1], options).joinMode).toBe('OPEN');
    expect(chooseKind(asked, options[0], options).joinMode).toBe('APPROVAL');
  });

  test('drafts round-trip without the ticked rules', () => {
    const body = draftBody({ ...jog, acceptedRules: true }, 'ACTIVITY');
    expect(body).toMatchObject({ optionKey: 'running', destination: 'ACTIVITY', title: jog.title });
    expect('acceptedRules' in body.data).toBe(false);
    const back = formFromDraft({ id: 'd1', optionKey: 'running', destination: 'ACTIVITY', title: jog.title, data: body.data, publishedId: null, updatedAt: '' });
    expect(back.acceptedRules).toBe(false);
    expect(back.meetingPoint).toBe('Coco Beach entrance');
  });

  test('repeating sessions match the server rules', () => {
    const weekly = sessionPreview({ scheduleType: 'RECURRING', repeatEvery: 'WEEKLY', repeatDays: [6], startDate: '2026-12-19', repeatUntil: '2027-01-09', customDates: [] });
    expect(weekly).toEqual(['2026-12-19', '2026-12-26', '2027-01-02', '2027-01-09']);
    const monthly = sessionPreview({ scheduleType: 'RECURRING', repeatEvery: 'MONTHLY', repeatDays: [], startDate: '2026-12-05', repeatUntil: '2027-02-28', customDates: [] });
    expect(monthly).toEqual(['2026-12-05', '2027-01-05', '2027-02-05']);
    expect(sessionPreview({ scheduleType: 'ONE_TIME', repeatEvery: 'WEEKLY', repeatDays: [6], startDate: '2026-12-19', repeatUntil: '', customDates: [] })).toEqual([]);
  });

  test('server field errors open the right sheet', () => {
    expect(sheetForError('schedule.startsAt', false)).toBe('when');
    expect(sheetForError('trip.departures', true)).toBe('trip');
    expect(sheetForError('location.meetingPoint', false)).toBe('where');
    expect(sheetForError('participation.price', false)).toBe('join');
    expect(sheetForError('host.organiserPhone', false)).toBe('host');
    expect(sheetForError('title', false)).toBe('basics');
  });

  test('small date and time helpers', () => {
    expect(addMinutes('23:30', 90)).toBe('01:00');
    expect(addMinutes('09:00', 120)).toBe('11:00');
    const days = nextDays(3, new Date('2026-12-31T09:00:00Z'));
    expect(days).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });

  test('a city alone is not a place: the builder asks for a venue or meeting point before Publish, as the server does', () => {
    const o = opt('running');
    const cityOnly: Form = { ...jog, meetingPoint: '', venue: '', privateLocation: '', cityId: 'arusha' };
    expect(completion(cityOnly, o).where).toBe(false);
    expect(firstGap(cityOnly, o)).toMatchObject({ sheet: 'where', key: 'gapWhere' });
    expect(completion({ ...cityOnly, venue: 'Sheikh Amri Abeid Stadium' }, o).where).toBe(true);
  });

  test('what to bring, cancellation terms, age and who it is for never stop a listing from publishing', () => {
    for (const key of ['running', 'conference', 'group-trip']) {
      const o = opt(key);
      const f: Form = key === 'group-trip'
        ? { ...jog, optionKey: key, destination: 'TRAVEL', description: 'x'.repeat(90), coverImage: 'https://example.com/a.jpg', departures: [{ startDate: '2027-01-10', endDate: '2027-01-13', capacity: '12' }], paid: true, price: '450000', tripDestinationId: 'd1' }
        : { ...jog, optionKey: key, destination: o.destination, venue: 'Hall' };
      const empty = { ...f, requirements: '', cancellationTerms: '', ageRestriction: '', eligibility: '' };
      expect(firstGap(empty, o)).toBeNull();
      expect(publishBody(empty, o, 'Africa/Dar_es_Salaam', null).participation.requirements ?? '').toBe('');
    }
  });

  test('each kind shows the place fields it needs first; events have no pick-up points up front', () => {
    expect(whereLayout('EVENT').first).toEqual(['venue']);
    expect(whereLayout('EVENT').later).toContain('points');
    expect(whereLayout('TRAVEL').first).toEqual(['meeting', 'points', 'directions']);
    expect(whereLayout('ACTIVITY').first).toEqual(['venue', 'meeting']);
    // Nothing is taken away: every field is either shown or one tap away.
    for (const kind of ['EVENT', 'TRAVEL', 'ACTIVITY'] as const) {
      const { first, later } = whereLayout(kind);
      expect([...first, ...later].sort()).toEqual(['directions', 'meeting', 'points', 'private', 'region', 'venue']);
    }
    // An event draft that already has pick-up points still shows them.
    const old = whereLayout('EVENT', { ...jog, venue: 'Hall', extraPoints: ['Mall'] });
    expect(old.first).toContain('points');
    expect(old.later).not.toContain('points');
  });
});

