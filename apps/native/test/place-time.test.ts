/* When something happens is shown in Tanzania time on every screen, whatever the phone is set to (as Explore). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatWhen } from '@/features/explore/data';
import { dateRange, passWhen } from '@/features/bookings/data';
import { localIso as hostIso } from '@/features/account/hosting';
import { nextDays } from '@/features/host/form';
import { longWhen, shortWhen } from '@/features/gaming/data';
import { localIso as gameIso } from '@/features/gaming/logic';
import { planDays, sessionTimes, sessionWhen } from '@/features/studyGroups/data';
import { longDate, shortDate, voteTime } from '@/features/voting/data';

// The test computers are on UTC: 19 Dec 22:57 in Tanzania is 19:57 on them.
const AT = '2026-12-19T19:57:00.000Z';
// 20 Dec 00:30 in Tanzania: still 19 Dec on them.
const LATE = '2026-12-19T21:30:00.000Z';

test('Explore shows Tanzania time', () => {
  expect(formatWhen(AT)).toContain('22:57');
});

test('passes, study groups, gaming and votes show the time Explore shows', () => {
  for (const said of [passWhen(AT, 'en-GB'), sessionWhen({ startsAt: AT, endsAt: null }, 'en-GB'), shortWhen(AT, 'en-GB'), longWhen(AT, 'en-GB'), voteTime(AT), shortDate(AT), longDate(AT)]) expect(said).toContain('22:57');
  for (const said of [passWhen(LATE, 'en-GB'), sessionWhen({ startsAt: LATE, endsAt: null }, 'en-GB'), shortWhen(LATE, 'en-GB'), voteTime(LATE)]) expect(said).toMatch(/20 Dec.*00:30/);
  expect(sessionWhen({ startsAt: AT, endsAt: LATE }, 'en-GB')).toMatch(/19 Dec.*22:57 – 20 Dec 00:30/);
  expect(dateRange(LATE, null, 'en-GB')).toBe('20 December 2026');
  expect(dateRange('2026-12-31T21:30:00Z', '2027-01-02T06:00:00Z', 'en-GB')).toBe('1 January – 2 January 2027');
});

test('a time a host types is the time everybody sees', () => {
  expect(hostIso('2026-12-20', '18:30')).toBe('2026-12-20T15:30:00.000Z');
  expect(gameIso('2026-12-20', '18:30')).toBe('2026-12-20T15:30:00.000Z');
  const { startsAt } = sessionTimes(new Date(2026, 11, 20), '18:30', 90);
  expect(startsAt).toBe('2026-12-20T15:30:00.000Z');
  for (const iso of [hostIso('2026-12-20', '18:30')!, gameIso('2026-12-20', '18:30'), startsAt]) expect(formatWhen(iso)).toMatch(/20 Dec.*18:30/);
  expect(planDays(new Date(LATE), 2).map((d) => d.getDate())).toEqual([20, 21]);
});

test('the days to choose from start with today in Tanzania', () => {
  // 20 Dec 00:30 in Tanzania, still the 19th on a phone set to UTC or further west.
  expect(nextDays(3, new Date(LATE))).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  // 31 Dec 22:57 in Tanzania, already the 1st on a phone set further east.
  expect(nextDays(2, new Date('2026-12-31T19:57:00Z'))).toEqual(['2026-12-31', '2027-01-01']);
});

/** Screens that write the time themselves. */
const SCREENS: [string, RegExp][] = [
  ['account/MyExperiencesScreen', /new Date\(iso\)\.toLocaleString\(.*/],
  ['account/HostingScreen', /new Date\(iso\)\.toLocaleString\(.*/],
  ['account/ManageListingScreen', /new Date\(iso\)\.toLocaleString\(.*/],
  ['communities/CommunityScreen', /new Date\(a\.startsAt\)\.toLocaleString\(.*/],
  ['chats/InboxScreen', /new Date\(row\.startsAt\)\.toLocaleDateString\(.*/],
  ['host/HostHomeScreen', /new Date\(m\.startsAt\)\.toLocaleDateString\(.*/],
  ['bookings/PassScreens', /new Date\(p\.checkedInAt\)\.toLocaleString\(.*/],
  ['travel/TripScreen', /new Date\(d\.bookingDeadline\)\.toLocaleDateString\(.*/],
];
test.each(SCREENS)('%s gives the place\'s time zone', (file, line) => {
  const found = line.exec(readFileSync(join(__dirname, `../src/features/${file}.tsx`), 'utf8'));
  expect(found?.[0]).toContain('timeZone: PLACE_ZONE');
});

test('a vote opens and closes at the Tanzania time picked', () => {
  const maker = readFileSync(join(__dirname, '../src/features/voting/VoteMakerScreen.tsx'), 'utf8');
  expect(maker).toMatch(/const split = .*placeDay\(x\).*placeClock\(x\)/);
  expect(maker).toMatch(/const join = .*placeInstant\(m\.d, m\.t\)/);
});
