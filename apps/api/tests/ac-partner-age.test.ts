import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ACCOUNTS, prisma } from './helpers';
import { eventually, harness, settle, type Harness, type Member } from './p1-child-helpers';
import { activityIsTeamRun, communityIsTeamRun } from '../src/services/ageSafety';
import { roleNamed, uniq } from './acDesk';

/**
 * Repair 4, part A, finding 10: a partner account is an outside business, not Enhakkore's team. For the age
 * rules it is an ordinary adult: under-16s appear to it as "Member" wherever chats show people, and a space
 * it opens is not an approved mixed-age space. Enhakkore's own staff keep what they had.
 */
let h: Harness;
let kid: Member;
let adult: Member;
let partner: Member;
let mixed: Member;
let staff: Member;
let community = { id: '', slug: '' };
let chat = '';

const BUSINESS = roleNamed('Business Partner').permissions;
async function give(member: Member, roles: { permissions: string[]; scope: 'ALL' | 'OWN' }[]) {
  const made = await Promise.all(roles.map((role) => prisma.adminRole.create({ data: { name: `age-${uniq()}`, permissions: JSON.stringify(role.permissions), scope: role.scope } })));
  await prisma.user.update({ where: { id: member.id }, data: { role: 'STAFF', adminRoleId: made[0]!.id } });
  for (const role of made.slice(1)) await prisma.userAdminRole.create({ data: { userId: member.id, roleId: role.id } });
}

before(async () => {
  h = await harness('ac');
  [kid, adult, partner, mixed, staff] = await Promise.all([h.member('ackid', 15), h.member('acadult', 30), h.member('acpartner', 35), h.member('acmixed', 36), h.member('acstaff', 37)]) as [Member, Member, Member, Member, Member];
  await give(partner, [{ permissions: BUSINESS, scope: 'OWN' }]);
  await give(mixed, [{ permissions: BUSINESS, scope: 'OWN' }, { permissions: ['stories.view'], scope: 'ALL' }]);
  await give(staff, [{ permissions: ['stories.view'], scope: 'ALL' }]);
  community = await prisma.community.create({ data: { slug: `ac-${uniq()}`.toLowerCase(), name: 'Sample community', summary: 'A sample', kind: 'COMMUNITY', official: true, status: 'PUBLISHED', chatEnabled: true } });
  for (const who of [kid, adult, partner, mixed, staff]) assert.equal((await h.api.request('POST', `/community/communities/${community.slug}/join`, { token: who.token, body: {} })).status, 200);
  chat = (await prisma.conversation.findFirstOrThrow({ where: { subjectType: 'COMMUNITY', subjectId: community.id } })).id;
});
after(async () => h.close());

const names = (value: unknown) => JSON.stringify(value).includes(kid.username) || JSON.stringify(value).includes(kid.name);

test('live chat, history and members: everyone in a community chat sees an under-16 by name, partner accounts included', async () => {
  const open = await Promise.all([adult, partner, mixed, staff].map(async (who) => ({ who, ...(await h.open(who.token)) })));
  for (const { s } of open) assert.equal((await h.join(s, chat)).ok, true);
  const sent = await h.api.request('POST', `/experience-chats/${chat}/messages`, { token: kid.token, body: { body: 'hello from class' } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const live = await eventually(() => (open.every(({ events }) => events.some((event) => event.name === 'message:new')) ? open : null));
  assert.ok(live, 'everyone received it');
  for (const { who, events } of live) assert.equal(names(events), true, who.username);
  for (const who of [adult, partner]) {
    const history = await h.api.request('GET', `/experience-chats/${chat}/messages`, { token: who.token });
    const view = await h.api.request('GET', `/experience-chats/${chat}`, { token: who.token });
    assert.ok(names(history.body) && names(view.body), who.username);
    assert.doesNotMatch(JSON.stringify([history.body, view.body]), /dateOfBirth|ageGroup|ageCategory|isMinor|under18/i, 'no age is sent');
  }
});

test('the profile of someone under 18 is private to a partner account as to any member: name, username and photo only', async () => {
  const card = async (who: Member) => (await h.api.request('GET', `/public/u/${kid.username}`, { token: who.token })).body;
  assert.equal((await card(partner)).private, true);
  assert.deepEqual(await card(partner), await card(adult), 'the profile answers alike');
});

test('trip chat: a partner who travels sees travellers by name whatever their age; a hidden profile stays unnamed to them', async () => {
  const michaelId = (await prisma.user.findUniqueOrThrow({ where: { email: ACCOUNTS.michael } })).id;
  const conversation = await prisma.conversation.findFirstOrThrow({ where: { members: { some: { userId: michaelId } }, departure: { bookings: { some: { userId: michaelId, status: 'CONFIRMED' } } } }, include: { departure: true } });
  await prisma.conversation.update({ where: { id: conversation.id }, data: { archivedAt: null } });
  await prisma.tripDate.update({ where: { id: conversation.tripDateId! }, data: { endDate: new Date(Date.now() + 10 * 86_400_000) } });
  await prisma.user.update({ where: { id: adult.id }, data: { profileVisibility: 'HIDDEN' } });
  for (const who of [kid, partner, mixed, adult]) {
    await prisma.conversationMember.create({ data: { conversationId: conversation.id, userId: who.id, role: 'TRAVELER' } });
    await prisma.booking.create({ data: { reference: `ACT-${who.id.slice(-8)}`.toUpperCase(), tripId: conversation.departure!.tripId, tripDateId: conversation.tripDateId!, userId: who.id, status: 'CONFIRMED', paymentStatus: 'APPROVED', tripAmount: 1000, totalAmount: 1000 } });
  }
  const watch = await h.open(partner.token);
  assert.equal((await h.join(watch.s, conversation.id)).ok, true);
  const send = (who: Member, body: string) => h.api.request('POST', `/conversations/${conversation.id}/messages`, { token: who.token, body: { body } });
  assert.equal((await send(kid, 'are we there yet')).status, 201);
  assert.equal((await send(adult, 'quiet traveller here')).status, 201);
  assert.equal((await send(partner, 'partner on the bus')).status, 201);
  assert.ok(await eventually(() => ['are we there yet', 'quiet traveller here'].every((text) => watch.events.some((event) => JSON.stringify(event).includes(text))) || null));
  await settle(100);
  assert.equal(names(watch.events), true);
  const hides = (value: unknown) => !JSON.stringify(value).includes(adult.username) && !JSON.stringify(value).includes(adult.name);
  assert.ok(hides(watch.events), 'live copies do not name the hidden profile');
  for (const path of ['', '/messages']) {
    const view = await h.api.request('GET', `/conversations/${conversation.id}${path}`, { token: partner.token });
    assert.equal(view.status, 200);
    assert.equal(names(view.body), true, `partner reads ${path || 'the chat'}`);
    assert.ok(hides(view.body), 'nor does the history');
    assert.ok(JSON.stringify((await h.api.request('GET', `/conversations/${conversation.id}${path}`, { token: kid.token })).body).includes(partner.name), 'an under-16 sees the partner by name too');
  }
  await prisma.user.update({ where: { id: adult.id }, data: { profileVisibility: 'MEMBERS' } });
});

test('a space opened by a partner is a member-made space, not one of the official ones', async () => {
  for (const [who, expected] of [[partner, false], [adult, false], [mixed, true], [staff, true]] as const) {
    assert.equal(await communityIsTeamRun({ official: false, createdById: who.id }), expected);
    assert.equal(await activityIsTeamRun({ source: 'MEMBER', organiserUserId: who.id }), expected);
  }
  // A partner whose identity the team checked runs mixed-age activities like any approved organiser.
  await prisma.organiserApplication.create({ data: { userId: partner.id, legalName: 'Sample Business', phone: '+255700000001', email: 'b@sample.test', description: 'x', status: 'APPROVED', identityCheckedAt: new Date() } });
  assert.equal(await activityIsTeamRun({ source: 'MEMBER', organiserUserId: partner.id }), true);
});

test('an under-16 can join a community a partner opened, like any member', async () => {
  const own = await prisma.community.create({ data: { slug: `acp-${uniq()}`.toLowerCase(), name: 'Partner community', summary: 'A sample', kind: 'COMMUNITY', status: 'PUBLISHED', chatEnabled: true, createdById: partner.id } });
  for (const who of [kid, adult]) assert.equal((await h.api.request('POST', `/community/communities/${own.slug}/join`, { token: who.token, body: {} })).status, 200);
});
