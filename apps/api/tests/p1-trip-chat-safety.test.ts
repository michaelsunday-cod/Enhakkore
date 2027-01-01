import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ACCOUNTS, prisma } from './helpers';
import { pushTestOutbox } from '../src/services/push';
import { eventually, harness, settle, type Harness, type Member } from './p1-child-helpers';

/**
 * P1 / A2-1 (and A2-10): trip group chats (routes/conversations.ts) are open to every age together.
 *  - Names: travellers see each other by name, whatever their age. A member who hid their profile is
 *    "Member" to other travellers, with no id, username, avatar or country; the organiser and Enhakkore's
 *    team see everyone. Members list, messages, pinned, documents, the inbox row and live socket copies.
 *  - Country respects the member's location-privacy setting.
 *  - Notifications carry no author name (row and push).
 *  - Posting: own-storage attachments only (no javascript:, no outside hosts), the sexual-content filter
 *    (held for a moderator, nobody removed automatically), and no outside links for travellers (the
 *    organiser and team may link).
 *  - A seat that was left or banned is not a member (REST and live channel).
 */
let h: Harness;
let organiser = '';
let admin = '';
let michael = '';
let michaelId = '';
let organiserId = '';
let conversationId = '';
let tripId = '';
let departureId = '';
let kid: Member;
let kid2: Member;
let adult: Member;
let quietOne: Member;
let ownHost = '';

async function seat(m: Member, extra: { leftAt?: Date; bannedAt?: Date } = {}) {
  await prisma.conversationMember.create({ data: { conversationId, userId: m.id, role: 'TRAVELER', ...extra } });
  await prisma.booking.create({ data: { reference: `P1C-${m.id.slice(-8)}`.toUpperCase(), tripId, tripDateId: departureId, userId: m.id, status: 'CONFIRMED', paymentStatus: 'APPROVED', tripAmount: 1000, totalAmount: 1000 } });
}

async function post(token: string, body: Record<string, unknown>) {
  return h.api.request('POST', `/conversations/${conversationId}/messages`, { token, body });
}

before(async () => {
  h = await harness('tc');
  organiser = await h.api.login(ACCOUNTS.organizer);
  admin = await h.api.login(ACCOUNTS.admin);
  michael = await h.api.login(ACCOUNTS.michael);
  michaelId = (await prisma.user.findUniqueOrThrow({ where: { email: ACCOUNTS.michael } })).id;
  organiserId = (await prisma.user.findUniqueOrThrow({ where: { email: ACCOUNTS.organizer } })).id;
  // Michael's current Mikumi departure (confirmed booking): made current so the group takes posts.
  const conversation = await prisma.conversation.findFirstOrThrow({ where: { members: { some: { userId: michaelId } }, departure: { trip: { organizer: { userId: organiserId } }, bookings: { some: { userId: michaelId, status: 'CONFIRMED' } } } } });
  const booking = await prisma.booking.findFirstOrThrow({ where: { userId: michaelId, status: 'CONFIRMED', tripDateId: conversation.tripDateId! } });
  conversationId = conversation.id;
  tripId = booking.tripId;
  departureId = booking.tripDateId;
  await prisma.conversation.update({ where: { id: conversationId }, data: { archivedAt: null } });
  await prisma.tripDate.update({ where: { id: departureId }, data: { endDate: new Date(Date.now() + 10 * 86_400_000) } });
  kid = await h.member('tripkid', 14, { country: 'Kenya' });
  kid2 = await h.member('tripkidb', 13);
  adult = await h.member('tripadult', 30);
  quietOne = await h.member('triphidden', 29, { country: 'Kenya' });
  await prisma.user.update({ where: { id: quietOne.id }, data: { profileVisibility: 'HIDDEN' } });
  for (const m of [kid, kid2, adult, quietOne]) await seat(m);
  ownHost = new URL(h.api.base).host;
});
after(async () => h.close());

describe('A2-1 who is named', () => {
  test('another traveller sees a hidden profile only as "Member" in the members list, messages, pinned items, documents and the inbox row', async () => {
    const hello = await post(quietOne.token, { body: 'hello from the back seat' });
    assert.equal(hello.status, 201, JSON.stringify(hello.body));
    const doc = await post(quietOne.token, { kind: 'DOCUMENT', body: 'packing list', attachments: [`http://${ownHost}/api/uploads/p1-packing.pdf`] });
    assert.equal(doc.status, 201, JSON.stringify(doc.body));
    assert.equal((await h.api.request('POST', `/conversations/${conversationId}/messages/${hello.body.id}/pin`, { token: organiser })).status, 200);

    for (const viewer of [michael, adult.token]) {
      const view = await h.api.request('GET', `/conversations/${conversationId}`, { token: viewer });
      assert.equal(view.status, 200, JSON.stringify(view.body));
      const text = JSON.stringify(view.body);
      for (const secret of [quietOne.id, quietOne.name, quietOne.username, 'Kenya', `${quietOne.username}.jpg`]) assert.ok(!text.includes(secret), `GET /:id leaks ${secret}`);
      const anonymous = view.body.members.filter((m: { anonymous?: boolean }) => m.anonymous);
      assert.ok(anonymous.length >= 1, 'listed as an anonymous member');
      for (const m of anonymous) {
        assert.equal(m.name, 'Member');
        assert.equal(m.avatarUrl, null);
        assert.equal(m.country, null);
        assert.ok(!m.id || m.id.startsWith('hidden-'), `anonymous member id ${m.id}`);
      }
      const pinned = view.body.pinned.find((m: { id: string }) => m.id === hello.body.id);
      assert.equal(pinned.author.name, 'Member');
      assert.equal(pinned.author.id, '');
      const document = view.body.documents.find((m: { id: string }) => m.id === doc.body.id);
      assert.equal(document.author.id, '');

      const list = await h.api.request('GET', `/conversations/${conversationId}/messages`, { token: viewer });
      const seen = list.body.items.find((m: { id: string }) => m.id === hello.body.id);
      assert.deepEqual({ id: seen.author.id, name: seen.author.name, avatarUrl: seen.author.avatarUrl }, { id: '', name: 'Member', avatarUrl: null });
      assert.ok(!JSON.stringify(list.body).includes(quietOne.id));
    }
    const inbox = await h.api.request('GET', '/conversations', { token: adult.token });
    const row = inbox.body.items.find((c: { id: string }) => c.id === conversationId);
    assert.ok(row.lastMessage, 'inbox row has a last message');
    assert.ok(!JSON.stringify(row).includes(quietOne.id) && !JSON.stringify(row).includes(quietOne.name), 'inbox row does not name them');
  });

  test('the organiser and Enhakkore\'s team still see every traveller by name and id', async () => {
    for (const viewer of [organiser, admin]) {
      const view = await h.api.request('GET', `/conversations/${conversationId}`, { token: viewer });
      assert.equal(view.status, 200, JSON.stringify(view.body));
      const listed = view.body.members.find((m: { id: string }) => m.id === quietOne.id);
      assert.ok(listed, 'the hidden profile is listed by id');
      assert.equal(listed.name, quietOne.name);
      const list = await h.api.request('GET', `/conversations/${conversationId}/messages`, { token: viewer });
      assert.ok(list.body.items.some((m: { author: { id: string; name: string } }) => m.author.id === quietOne.id && m.author.name === quietOne.name));
    }
  });

  test('travellers of every age see each other and the organiser by name, with no age anywhere', async () => {
    const byKid = await post(kid.token, { body: 'kid traveller here' });
    const byAdult = await post(adult.token, { body: 'adult traveller here' });
    assert.equal(byKid.status, 201, JSON.stringify(byKid.body));
    assert.equal(byAdult.status, 201, JSON.stringify(byAdult.body));
    const fromOrganiser = await post(organiser, { kind: 'ANNOUNCEMENT', body: 'Bus leaves at 7.' });
    assert.equal(fromOrganiser.status, 201, JSON.stringify(fromOrganiser.body));
    for (const viewer of [kid2.token, michael]) {
      const view = await h.api.request('GET', `/conversations/${conversationId}`, { token: viewer });
      assert.equal(view.status, 200);
      for (const p of [kid, adult]) assert.equal(view.body.members.find((m: { id: string }) => m.id === p.id)?.name, p.name);
      assert.ok(view.body.members.some((m: { id: string }) => m.id === organiserId), 'organiser by name');
      const list = await h.api.request('GET', `/conversations/${conversationId}/messages`, { token: viewer });
      const author = (id: string) => list.body.items.find((m: { id: string }) => m.id === id).author;
      assert.deepEqual([author(byKid.body.id).id, author(byAdult.body.id).id, author(fromOrganiser.body.id).id], [kid.id, adult.id, organiserId]);
      assert.equal(author(fromOrganiser.body.id).isOrganizer, true);
      assert.doesNotMatch(JSON.stringify([view.body, list.body]), /dateOfBirth|ageGroup|ageCategory|isMinor|under-?1[68]/i);
    }
  });

  test('country follows the member\'s location-privacy setting, for travellers and the organiser alike', async () => {
    const quiet = await h.member('tripquiet', 32, { country: 'Uganda' });
    await prisma.user.update({ where: { id: quiet.id }, data: { profileFields: JSON.stringify({ location: 'PRIVATE' }) } });
    await seat(quiet);
    for (const viewer of [michael, organiser]) {
      const view = await h.api.request('GET', `/conversations/${conversationId}`, { token: viewer });
      const listed = view.body.members.find((m: { id: string }) => m.id === quiet.id);
      assert.ok(listed, 'listed by name');
      assert.equal(listed.country, null, 'country hidden');
    }
    const own = await h.api.request('GET', `/conversations/${conversationId}`, { token: quiet.token });
    assert.equal(own.body.members.find((m: { id: string }) => m.id === quiet.id).country, 'Uganda', 'a member sees their own country');
    const shown = (await h.api.request('GET', `/conversations/${conversationId}`, { token: michael })).body.members.find((m: { id: string }) => m.id === adult.id);
    assert.equal(shown.country, 'Tanzania', 'the default setting still shows the country to members');
  });
});

describe('A2-1 live copies', () => {
  test('socket copies: another traveller gets "Member" for a hidden profile, the organiser gets the name; everyone else is named to everyone', async () => {
    const adultSocket = await h.open(michael);
    const organiserSocket = await h.open(organiser);
    const kidSocket = await h.open(kid2.token);
    for (const s of [adultSocket, organiserSocket, kidSocket]) assert.deepEqual(await h.join(s.s, conversationId), { ok: true });
    const posted = await post(quietOne.token, { body: 'live hello' });
    assert.equal(posted.status, 201);
    const copy = (s: typeof adultSocket, id: string) => eventually(() => s.events.find((e) => e.name === 'message:new' && e.payload.message.id === id));
    assert.equal((await copy(adultSocket, posted.body.id))!.payload.message.author.id, '');
    assert.equal((await copy(adultSocket, posted.body.id))!.payload.message.author.name, 'Member');
    assert.equal((await copy(organiserSocket, posted.body.id))!.payload.message.author.id, quietOne.id);
    assert.equal((await copy(kidSocket, posted.body.id))!.payload.message.author.id, '');

    const byKid = await post(kid.token, { body: 'kid live' });
    assert.equal((await copy(adultSocket, byKid.body.id))!.payload.message.author.id, kid.id);

    const byAdult = await post(adult.token, { body: 'adult live' });
    assert.equal((await copy(kidSocket, byAdult.body.id))!.payload.message.author.id, adult.id);
    const byOrganiser = await post(organiser, { body: 'organiser live' });
    assert.equal((await copy(kidSocket, byOrganiser.body.id))!.payload.message.author.id, organiserId, 'the organiser is named to everyone');
    assert.equal((await copy(adultSocket, byOrganiser.body.id))!.payload.message.author.id, organiserId);
  });
});

describe('A2-1 notifications', () => {
  test('the chat notice and its push name nobody, for every recipient', async () => {
    const link = `/account/groups/${conversationId}`;
    await prisma.notification.deleteMany({ where: { link } });
    pushTestOutbox.length = 0;
    const posted = await post(kid.token, { body: 'see you all at the gate' });
    assert.equal(posted.status, 201);
    const rows = await eventually(async () => {
      const found = await prisma.notification.findMany({ where: { link, type: 'CHAT_MESSAGE' } });
      return found.some((n) => n.userId === michaelId) && found.some((n) => n.userId === organiserId) ? found : null;
    });
    assert.ok(rows, 'members were notified');
    for (const n of rows!) {
      assert.match(n.title, /^New messages · /);
      assert.ok(!n.title.includes(kid.name) && !n.body.includes('tripkid') && !n.body.includes(kid.username), `notification names the author: ${n.title} / ${n.body}`);
    }
    const pushes = await eventually(() => (pushTestOutbox.some((p) => p.userId === michaelId) ? pushTestOutbox : null));
    assert.ok(pushes, 'push sent');
    for (const p of pushes!.filter((x) => x.link === link)) {
      assert.ok(!JSON.stringify(p).includes('tripkid'), `push names the author: ${JSON.stringify(p)}`);
      assert.equal(p.icon ?? null, null, 'push carries no author picture');
    }
  });
});

describe('A2-1 posting safety', () => {
  test('REGRESSION (sec-final VULN trip group): javascript: and outside-host attachments are refused with 400; an own-storage attachment works', async () => {
    for (const url of ['javascript:alert(1)', 'https://tracker.example.net/uploads/pixel.gif', 'data:text/html,<script>alert(1)</script>', 'https://res.cloudinary.com.evil.example/uploads/x.jpg']) {
      const r = await post(kid.token, { kind: 'IMAGE', body: 'look', attachments: [url] });
      assert.equal(r.status, 400, `${url}: ${JSON.stringify(r.body)}`);
    }
    const ok = await post(kid.token, { kind: 'IMAGE', body: 'our photo', attachments: [`http://${ownHost}/api/uploads/p1-photo.jpg`] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const stored = await prisma.message.count({ where: { conversationId, attachments: { contains: 'javascript:' } } });
    assert.equal(stored, 0);
  });

  test('sexual text waits for a moderator: never delivered, no notice in the group, and three catches remove nobody', async () => {
    const offender = await h.member('tripstrike', 15);
    await seat(offender);
    const before = await prisma.message.count({ where: { conversationId } });
    for (let i = 1; i <= 3; i++) {
      const r = await post(offender.token, { body: `send nudes ${i}` });
      assert.equal(r.status, 422, JSON.stringify(r.body));
      assert.equal(r.body.error?.code, 'held_for_review');
      assert.match(r.body.error?.message ?? '', /waiting for a moderator/);
    }
    assert.equal(await prisma.message.count({ where: { conversationId } }), before, 'nothing written to the group, not even a notice');
    assert.equal(await prisma.moderationHold.count({ where: { surface: 'CHAT_MESSAGE', contextId: conversationId, authorId: offender.id, status: 'PENDING' } }), 3, 'each one waits for review');
    assert.equal(await prisma.moderationStrike.count({ where: { userId: offender.id, conversationId } }), 3, 'kept in the moderation history');
    const row = await prisma.conversationMember.findUniqueOrThrow({ where: { conversationId_userId: { conversationId, userId: offender.id } } });
    assert.ok(!row.bannedAt && !row.leftAt, 'not removed automatically');
    assert.equal((await h.api.request('GET', `/conversations/${conversationId}`, { token: offender.token })).status, 200, 'still in the group');
    assert.equal((await post(offender.token, { body: 'sorry, see you at the gate' })).status, 201, 'can still post');
    // A moderator approves one (a false positive): it reaches the trip group under its author.
    const hold = await prisma.moderationHold.findFirstOrThrow({ where: { surface: 'CHAT_MESSAGE', contextId: conversationId, authorId: offender.id, status: 'PENDING' }, orderBy: { createdAt: 'asc' } });
    const approved = await h.api.request('POST', `/cc/content-moderation/holds/${hold.id}/approve`, { token: admin, body: {} });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const stored = await prisma.message.findUniqueOrThrow({ where: { id: approved.body.publishedId } });
    assert.equal(stored.conversationId, conversationId);
    assert.equal(stored.userId, offender.id);
    const seen = await h.api.request('GET', `/conversations/${conversationId}/messages?limit=80`, { token: michael });
    assert.ok(seen.body.items.some((m: { id: string }) => m.id === stored.id), 'another traveller reads it');
  });

  test('outside links: refused for a traveller (422), allowed for the organiser and the team; Enhakkore links are fine for everyone', async () => {
    const r = await post(adult.token, { body: 'cheaper here: https://example.com/deal' });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.error?.code, 'link_blocked');
    assert.equal((await post(kid.token, { body: 'add me on sketchy.xyz' })).status, 422);
    assert.equal((await post(adult.token, { body: 'details at https://theenhakkore.com/travel/mikumi' })).status, 201);
    assert.equal((await post(organiser, { body: 'Park rules: https://www.tanzaniaparks.go.tz/rules' })).status, 201);
  });
});

describe('A2-1 / A2-10 access', () => {
  test('a left or banned seat cannot read, post or join live; a stranger gets 404', async () => {
    const left = await h.member('tripleft', 30);
    const banned = await h.member('tripban', 30);
    await seat(left, { leftAt: new Date() });
    await seat(banned, { bannedAt: new Date() });
    const stranger = await h.member('tripstranger', 30);
    for (const m of [left, banned, stranger]) {
      assert.equal((await h.api.request('GET', `/conversations/${conversationId}`, { token: m.token })).status, 404, m.username);
      assert.equal((await h.api.request('GET', `/conversations/${conversationId}/messages`, { token: m.token })).status, 404, m.username);
      assert.equal((await post(m.token, { body: 'hi' })).status, 404, m.username);
      const s = await h.open(m.token);
      assert.equal((await h.join(s.s, conversationId)).ok, false, `${m.username} joined live`);
    }
    const inbox = await h.api.request('GET', '/conversations', { token: banned.token });
    assert.ok(!inbox.body.items.some((c: { id: string }) => c.id === conversationId), 'a banned seat is not in the trip-group list');
  });

  test('legitimate use keeps working: travellers post, the organiser pins and announces, the itinerary shows, archived groups are read-only', async () => {
    const mine = await post(michael, { body: 'Looking forward to it' });
    assert.equal(mine.status, 201);
    assert.equal(mine.body.author.id, michaelId, 'own message keeps the author');
    const view = await h.api.request('GET', `/conversations/${conversationId}`, { token: michael });
    assert.equal(view.body.canPost, true);
    assert.ok(Array.isArray(view.body.trip.itinerary));
    assert.equal((await h.api.request('POST', `/conversations/${conversationId}/archive`, { token: organiser, body: { archive: true } })).status, 200);
    assert.equal((await post(michael, { body: 'after archive' })).status, 403);
    assert.equal((await h.api.request('GET', `/conversations/${conversationId}/messages`, { token: michael })).status, 200);
    assert.equal((await h.api.request('POST', `/conversations/${conversationId}/archive`, { token: organiser, body: { archive: false } })).status, 200);
    await settle(100);
  });
});
