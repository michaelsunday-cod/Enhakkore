import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appRouteFor } from '../src/appLinks';
import { inviteAnswer, inviteCalls, inviteCard, inviteFrom, inviteLink, invitePath, inviteTarget, invitedPage, notificationPath, type InviteTarget } from '../src/invites';

const NOW = Date.parse('2027-01-10T12:00:00Z');
const at = (kind: string, slug = 'x', search = ''): InviteTarget => inviteTarget(kind, slug, search)!;

test('an invitation has one address, and it keeps its code', () => {
  assert.equal(invitePath({ kind: 'activity', slug: 'morning-run' }), '/invite/activity/morning-run');
  const secret = at('community', 'night-owls', 'invite=abcDEF_123');
  assert.equal(invitePath(secret), '/invite/community/night-owls?invite=abcDEF_123');
  assert.deepEqual(inviteFrom(invitePath(secret)), secret);
  assert.equal(appRouteFor('https://theenhakkore.com/invite/event/launch'), '/invite/event/launch');
});

test('older links become the card; the card links back without going round in circles', () => {
  assert.deepEqual(inviteFrom('/experiences/nightlife/rooftop?code=ABCD1234'), at('night', 'rooftop', 'invite=ABCD1234'));
  assert.equal(inviteLink('https://theenhakkore.com/experiences/communities/owls?invite=tok_12345'), 'https://theenhakkore.com/invite/community/owls?invite=tok_12345');
  assert.equal(invitedPage(at('night', 'rooftop', 'code=ABCD1234')), '/experiences/nightlife/rooftop?code=ABCD1234&seen=1');
  assert.equal(invitedPage(at('event', 'launch')), '/events/launch');
});

test('other addresses and unsafe parts are never an invitation', () => {
  for (const path of ['/', '/activities', '/activities/a/b', '/trips/safari', '/invite/admin/x', '/invite/activity/..', '/invite/activity/a%2Fb', '/experiences/places/cafe']) assert.equal(inviteFrom(path), null, path);
  assert.equal(inviteLink('https://theenhakkore.com/trips/safari'), 'https://theenhakkore.com/trips/safari');
  assert.equal(at('community', 'x', 'invite=<script>').code, null);
});

test('only a personal invitation notification opens the card', () => {
  assert.equal(notificationPath('INVITATION', '@amani invited you', '/events/launch'), '/invite/event/launch');
  assert.equal(notificationPath('INVITATION', 'Invitation: Night Owls', '/experiences/gaming/groups/owls'), '/invite/guild/owls');
  assert.equal(notificationPath('INVITATION', 'New join request', '/experiences/communities/owls'), '/experiences/communities/owls');
  assert.equal(notificationPath('UPDATE', '@amani invited you', '/events/launch'), '/events/launch');
  assert.equal(notificationPath('INVITATION', '@amani invited you', '/trips/safari'), '/trips/safari');
});

test('the card follows what the server says about this person', () => {
  const activity = { title: 'Morning run', status: 'PUBLISHED', startsAt: '2027-01-12T04:00:00Z', timezone: 'Africa/Nairobi', joinMode: 'INSTANT', capacity: 2 };
  const read = (more: object, extra: object = {}) => inviteCard(at('activity'), { activity: { ...activity, ...more }, approvedCount: 1, viewer: null, ...extra }, NOW);
  assert.equal(read({}).state, 'open');
  assert.equal(read({}).action, 'join');
  assert.deepEqual(read({}).people, [], 'nobody is named unless the server names them');
  assert.equal(read({}, { approvedCount: 2 }).action, 'waitlist');
  assert.equal(read({ joinMode: 'APPROVAL' }).action, 'request');
  assert.equal(read({}, { viewer: { requestStatus: 'REQUESTED' } }).state, 'waiting');
  assert.equal(read({}, { viewer: { requestStatus: 'APPROVED' } }).state, 'in');
  assert.equal(read({ status: 'CANCELLED' }).state, 'cancelled');
  assert.equal(read({ startsAt: '2027-01-01T04:00:00Z' }).state, 'ended');
  assert.equal(read({ startsAt: '2027-01-01T04:00:00Z', recurrence: 'Every Saturday' }).state, 'open');
});

test('events, private groups, nights and gaming groups', () => {
  const event = inviteCard(at('event'), { title: 'Launch', status: 'PUBLISHED', startsAt: '2027-02-01T18:00:00Z', minAge: 18, host: 'ENHAKKORE' }, NOW);
  assert.deepEqual([event.state, event.action, event.minAge, event.host], ['open', 'tickets', 18, 'Enhakkore']);
  assert.equal(inviteCalls(at('event')).join, null, 'tickets are bought on the event page');
  const group = { community: { name: 'Owls', accessType: 'PRIVATE', members: 4 }, viewer: null };
  assert.equal(inviteCard(at('community'), group, NOW).state, 'locked');
  assert.equal(inviteCard(at('community', 'x', 'invite=tok_12345'), group, NOW).state, 'open');
  assert.deepEqual(inviteCalls(at('community', 'owls', 'invite=tok_12345')).join, { path: '/community/groups/owls/join', body: { invite: 'tok_12345' } });
  const night = inviteCard(at('night'), { gathering: { title: 'Rooftop', status: 'PUBLISHED', visibility: 'PUBLIC', startsAt: '2027-02-01T18:00:00Z', ageRestriction: '21+', host: { id: '', name: 'Hidden' } }, counts: { going: 3 }, viewer: null }, NOW);
  assert.deepEqual([night.minAge, night.host, night.people.length, night.action], [21, null, 0, 'going']);
  const guild = { group: { name: 'Lions', privacy: 'INVITE', memberCount: 9 }, viewer: null };
  assert.equal(inviteCard(at('guild'), guild, NOW).state, 'closed');
  assert.equal(inviteCard(at('guild', 'x', 'invite=CODE1'), guild, NOW).state, 'open');
});

test('"you are in" needs the server to say so', () => {
  assert.equal(inviteAnswer({ status: 'APPROVED', chatId: 'c1' }).state, 'in');
  assert.deepEqual(inviteAnswer({ joined: false, status: 'PENDING', chatId: 'c1' }), { state: 'waiting', chatId: null, message: null });
  assert.equal(inviteAnswer({}).state, 'waiting');
});
