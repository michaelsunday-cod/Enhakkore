/**
 * UX round (30 Dec): Explore filters, recent searches and the builder's Where rules.
 * These rules match the app so the website and the app behave the same.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.resolve(__dirname, '..', 'src');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');

test('Show options per tab: Discover/Upcoming/Recaps, All events/Voting, nothing for communities', async () => {
  const { showOptions } = await import('../src/lib/exploreFilters.ts');
  assert.deepEqual(showOptions('activities').map((o) => o.label), ['Discover', 'Upcoming', 'Recaps']);
  assert.deepEqual(showOptions('activities', true).map((o) => o.label), ['Discover', 'Upcoming'], 'recaps cannot be searched');
  assert.deepEqual(showOptions('events').map((o) => o.label), ['All events', 'Voting']);
  assert.deepEqual(showOptions('communities'), []);
});

test('switching tab drops filters that do not apply', async () => {
  const { filtersFor } = await import('../src/lib/exploreFilters.ts');
  const v = { show: 'upcoming', city: 'Arusha', from: '2027-01-02', past: true };
  assert.deepEqual(filtersFor('communities', v), { show: '', city: 'Arusha', from: '', past: false });
  assert.deepEqual(filtersFor('events', v), { show: '', city: 'Arusha', from: '2027-01-02', past: true });
  assert.deepEqual(filtersFor('activities', { ...v, show: 'recaps' }), { show: 'recaps', city: '', from: '', past: false });
  assert.equal(filtersFor('events', { ...v, show: 'voting' }).past, false);
});

test('each active filter becomes one removable chip; the default view is not a chip', async () => {
  const { activeChips } = await import('../src/lib/exploreFilters.ts');
  assert.deepEqual(activeChips('activities', { show: '', city: '', from: '', past: false }), []);
  assert.deepEqual(activeChips('activities', { show: 'upcoming', city: 'Arusha', from: '', past: false }).map((c) => c.key), ['show', 'city']);
  assert.deepEqual(activeChips('events', { show: '', city: '', from: '2027-01-02', past: true }).map((c) => c.label), ['From 2 Jan', 'Past events too']);
});

test('recent searches: newest first, no repeats (any case), at most six, ignores one letter', async () => {
  const { addRecent, RECENT_MAX } = await import('../src/lib/exploreFilters.ts');
  let list = [];
  for (const q of ['run', 'Yoga', 'a', 'RUN', 'chess', 'hike', 'swim', 'football']) list = addRecent(list, q);
  assert.equal(list.length, RECENT_MAX);
  assert.deepEqual(list, ['football', 'swim', 'hike', 'chess', 'RUN', 'Yoga']);
});

test('Where: events start with the venue, trips with meeting and pick-up points; nothing is removed', async () => {
  const { whereLayout } = await import('../src/lib/hostWhere.ts');
  const all = (l) => [...l.first, ...l.later].sort();
  assert.deepEqual(whereLayout('EVENT').first, ['venue']);
  assert.ok(whereLayout('EVENT').later.includes('points'), 'pick-up points still reachable for an event');
  assert.deepEqual(whereLayout('TRAVEL').first, ['meeting', 'points', 'directions']);
  for (const k of ['EVENT', 'TRAVEL', 'ACTIVITY']) assert.deepEqual(all(whereLayout(k)), ['directions', 'meeting', 'points', 'private', 'region', 'venue']);
  const old = { venue: 'Hall', meetingPoint: '', extraPoints: ['Mall'], region: '', directions: '', privateLocation: '' };
  assert.ok(whereLayout('EVENT', old).first.includes('points'), 'an old event draft with points still shows them');
});

test('completion: a city alone is not a place; trips need a price; what to bring never blocks', async () => {
  const { whereComplete, joinComplete } = await import('../src/lib/hostWhere.ts');
  const base = { countryId: 'tz', mode: 'IN_PERSON', onlineDetails: '', venue: '', meetingPoint: '', extraPoints: [], region: '', directions: '', privateLocation: '' };
  assert.equal(whereComplete(base, false), false);
  assert.equal(whereComplete({ ...base, venue: 'Coco Beach' }, false), true);
  assert.equal(whereComplete({ ...base, mode: 'ONLINE', onlineDetails: 'Zoom link' }, false), true);
  assert.equal(whereComplete({ ...base, mode: 'ONLINE', onlineDetails: 'Zoom' }, true), false, 'a trip is never online');
  assert.equal(joinComplete({ paid: false, price: '', paymentInstructions: '' }, true), false);
  assert.equal(joinComplete({ paid: true, price: '450000', paymentInstructions: '' }, true), true);
  assert.equal(joinComplete({ paid: false, price: '', paymentInstructions: '' }, false), true);
  const builder = read('components/host/HostBuilder.tsx');
  assert.doesNotMatch(builder.match(/const parts = \{[\s\S]*?\};/)[0], /requirements/, 'requirements are not part of completion');
});

test('the builder uses these rules, and Published only appears after the server answers', () => {
  const builder = read('components/host/HostBuilder.tsx');
  assert.match(builder, /whereComplete\(/);
  assert.match(builder, /joinComplete\(/);
  assert.match(builder, /whereLayout\(/);
  const pub = builder.slice(builder.indexOf('async function publish()'));
  assert.ok(pub.indexOf("api.post<Published>('/host/builder/publish'") < pub.indexOf('setConfirmed(true)'), 'success state set only after the server confirms');
  assert.match(builder, /data-testid="host-published"/);
  assert.match(builder, /motion-safe:/, 'the tick animation is off under reduced motion');
});

test('Explore: no Discover/Upcoming/Recaps or All/Voting rows on the page; they are in the filter panel', () => {
  const page = read('components/explore/ExploreApp.tsx');
  assert.doesNotMatch(page, /activities-view-|events-view-/);
  assert.match(page, /data-testid="explore-filter-show"/);
  assert.match(page, /data-testid="explore-active-filters"/);
  assert.match(page, /data-testid="explore-recent"/);
});

test('small repairs from the release review stay in place', () => {
  const outbox = read('lib/useOutbox.ts');
  assert.match(outbox, /if \(live\) again\(\)/, 'waiting messages go again when the live connection is back');
  assert.match(outbox, /setTimeout\(\(\) => \{ tries\.current \+= 1; again\(\); \}/, 'and by themselves, less often each time');
  for (const page of ['chats', 'messages', 'groups']) assert.match(read(`app/account/${page}/[id]/page.tsx`), /useOutbox<[\s\S]*?\n    live,\n  \);/, `${page} tells the outbox when it is live`);
  assert.match(read('components/public/JoinPanel.tsx'), /instantFor\(activity\?\.joinMode \?\? joinMode\) && current !== 'DECLINED'/, 'after a no, Join asks the organiser');
  assert.match(read('components/xp/ActivityJoin.tsx'), /joinMode === 'APPROVAL' \|\| s === 'DECLINED' \? 'Request to join'/, 'and so does the bar at the bottom');
  const vote = read('components/voting/MemberVote.tsx');
  assert.match(vote, /lost && chosen\.length && chosen\.every/, 'a vote that was saved is never reported as not sent');
  assert.match(vote, /\{open && changing && <button/, 'nothing to keep once voting has closed');
  assert.match(read('components/recaps/Recaps.tsx'), /<p key=\{c\.id\} className="[^"]*\[overflow-wrap:anywhere\]/, 'a long word wraps');
  for (const f of ['components/xp/LegacyCommunity.tsx', 'components/gaming/Social.tsx', 'app/experiences/study-groups/page.tsx', 'app/account/gaming/page.tsx', 'app/account/host/page.tsx', 'app/admin/gaming/page.tsx']) assert.match(read(f), /pluralise\([\w.]+, 'member'\)/, `${f}: one member, two members`);
});
