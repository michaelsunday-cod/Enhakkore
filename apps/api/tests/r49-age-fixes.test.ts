import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ageGroup } from '@enhakkore/shared';
import { ACCOUNTS, openDeparture, prisma, startApi, type Api } from './helpers';

/**
 * Round-2 age-safety fixes (r49): the accepted age range at every date-of-birth entry point, the
 * permanent lock and the pause after a change of Nearby group. Updated on 1 January 2027 for the member
 * safety rules (docs/nearby/AGE_SAFETY_POLICY.md): what the pause covers, the trip page, the private-message
 * oracle, spaces and chats open to every age, and that a corrected date changes nobody's chats.
 */
let api: Api;
let adminToken: string;
const stamp = Date.now().toString(36);
let counter = 0;

function dobFor(age: number) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear() - age, d.getUTCMonth(), d.getUTCDate()) - 40 * 86400_000);
}
const day = (age: number) => dobFor(age).toISOString().slice(0, 10);

type M = { token: string; id: string; username: string; email: string };
async function member(prefix: string, age: number | null, visible = true): Promise<M> {
  counter += 1;
  const username = `${prefix}_${stamp}${counter}`.toLowerCase().slice(0, 20);
  const email = `${prefix}-r49f-${stamp}-${counter}@test.local`;
  const r = await api.request('POST', '/auth/register', {
    body: { name: `${prefix} Person`, email, password: 'TestPass-123', acceptedTerms: true, country: 'Tanzania', city: 'Dar es Salaam', dateOfBirth: age === null ? '1995-05-10' : day(age), username },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.user.id as string;
  if (age === null) await prisma.user.update({ where: { id }, data: { dateOfBirth: null } });
  const m = { token: r.body.token as string, id, username, email };
  if (visible) assert.equal((await api.request('PATCH', '/me', { token: m.token, body: { profileVisibility: 'MEMBERS' } })).status, 200);
  return m;
}
const ownerSets = (m: M, dateOfBirth: string) => api.request('PUT', `/cc/members/${m.id}/date-of-birth`, { token: adminToken, body: { dateOfBirth, reason: 'Checked an identity document.' } });

async function activity(organiser: M, extra: Record<string, unknown> = {}) {
  counter += 1;
  return prisma.activity.create({
    data: {
      slug: `r49-act-${stamp}-${counter}`, title: `R49 Activity ${counter}`, description: 'A member-hosted activity for the age-safety tests.', status: 'PUBLISHED', source: 'COMMUNITY',
      organiserName: 'Organiser', organiserUserId: organiser.id, startsAt: new Date(Date.now() + 5 * 86400_000), chatEnabled: true, ...extra,
    },
  });
}
const joinActivity = (m: M, slug: string) => api.request('POST', `/community/activities/${slug}/join`, { token: m.token, body: {} });

async function communityGroup(owner: M, name: string) {
  counter += 1;
  const r = await api.request('POST', '/community/groups', {
    token: owner.token,
    body: { kind: 'COMMUNITY', name: `${name} ${stamp} ${counter}`, description: 'A community group made for the age-safety tests.', country: 'Tanzania', city: 'Dar es Salaam', contactName: 'Owner Person', contactPhone: `+2557000${String(10000 + counter).slice(-5)}` },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.slug as string;
}

before(async () => {
  api = await startApi();
  adminToken = await api.login(ACCOUNTS.admin);
});
after(async () => api.close());

/* ------------------------------------------------- 1: age range and lock */

describe('date of birth: accepted range at every entry point, permanent lock', () => {
  test('registration refuses 100+ and under-13 dates, and rolled-over calendar dates', async () => {
    for (const [dateOfBirth, message] of [[day(100), 'Enter a real date of birth.'], [day(120), 'Enter a real date of birth.'], ['2001-02-30', 'Enter a real date of birth.'], [day(12), 'You need to be at least 13 to create an Enhakkore account.']]) {
      counter += 1;
      const r = await api.request('POST', '/auth/register', { body: { name: 'Range Person', email: `range-${stamp}-${counter}@test.local`, password: 'TestPass-123', acceptedTerms: true, country: 'Tanzania', dateOfBirth } });
      assert.equal(r.status, 422, `${dateOfBirth}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.error.fields.dateOfBirth, message);
    }
    assert.equal((await member('rgok', 99)).id.length > 0, true, '99 is still accepted');
  });

  test('PATCH /me first set, correction requests and the owner route use the same range', async () => {
    const first = await member('rgfs', null);
    for (const dateOfBirth of [day(100), day(120), day(12)]) {
      const r = await api.request('PATCH', '/me', { token: first.token, body: { dateOfBirth } });
      assert.equal(r.status, 400, `${dateOfBirth}: ${JSON.stringify(r.body)}`);
    }
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).dateOfBirth, null, 'nothing saved');

    const saved = await member('rgcr', 30);
    for (const dateOfBirth of [day(100), day(12)]) {
      const r = await api.request('POST', '/me/date-of-birth/correction', { token: saved.token, body: { dateOfBirth, reason: 'I typed the wrong year when I signed up.' } });
      assert.equal(r.status, 400, `${dateOfBirth}: ${JSON.stringify(r.body)}`);
    }
    assert.equal(await prisma.dobCorrectionRequest.count({ where: { userId: saved.id } }), 0);

    for (const dateOfBirth of [day(100), day(120), day(12), '2001-02-30']) assert.equal((await ownerSets(saved, dateOfBirth)).status, 400, dateOfBirth);
    assert.equal(ageGroup((await prisma.user.findUniqueOrThrow({ where: { id: saved.id } })).dateOfBirth), 'SIXTEEN_PLUS');
  });

  test('a request saved before the rule that is no longer acceptable cannot be approved', async () => {
    const m = await member('rgap', 30);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: m.id } });
    const req = await prisma.dobCorrectionRequest.create({ data: { userId: m.id, currentDob: user.dateOfBirth!, requestedDob: dobFor(119), reason: 'Saved before the accepted range existed.' } });
    const r = await api.request('POST', `/cc/age-reviews/${req.id}/approve`, { token: adminToken, body: { note: 'checked' } });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(ageGroup((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).dateOfBirth), 'SIXTEEN_PLUS');
  });

  test('a stored date stays locked even when it now reads as an unknown age (age-120 rollover)', async () => {
    const m = await member('rglk', 30);
    await prisma.user.update({ where: { id: m.id }, data: { dateOfBirth: dobFor(121) } });
    assert.equal(ageGroup((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).dateOfBirth), 'UNKNOWN');
    const status = await api.request('GET', '/me/date-of-birth', { token: m.token });
    assert.equal(status.body.locked, true, JSON.stringify(status.body));
    const r = await api.request('PATCH', '/me', { token: m.token, body: { dateOfBirth: day(14) } });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'dob_locked');
  });

  test('a first date of birth (none stored) starts no pause; unknown → a category by staff starts one', async () => {
    const fresh = await member('rgnp', null);
    assert.equal((await api.request('PATCH', '/me', { token: fresh.token, body: { dateOfBirth: day(30) } })).status, 200);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: fresh.id } })).ageCategoryChangedAt, null, 'first set: no pause');

    const rolled = await member('rgup', 30);
    await prisma.user.update({ where: { id: rolled.id }, data: { dateOfBirth: dobFor(121), ageCategoryChangedAt: null } });
    const r = await ownerSets(rolled, day(14));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ageCategory, 'UNDER16');
    assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: rolled.id } })).ageCategoryChangedAt, 'unknown (stored) → under-16 is a change of category with the 14-day pause');
  });
});

/* --------------------------------------------- 2: what the pause covers */

describe('the 14-day pause covers location only', () => {
  test('a paused member finds people, sees profiles, RSVPs and chats as usual, and cannot share a distance or use Nearby', async () => {
    const paused = await member('pvp', 30);
    const other = await member('pvo', 31);
    const host = await member('pvh', 32);
    await prisma.connection.create({ data: { requesterId: paused.id, addresseeId: other.id, status: 'ACCEPTED', respondedAt: new Date() } });
    await prisma.user.update({ where: { id: paused.id }, data: { ageCategoryChangedAt: new Date() } });
    assert.equal((await api.request('GET', `/public/u/${other.username}`, { token: paused.token })).status, 200);
    assert.ok(JSON.stringify((await api.request('GET', `/community/members?q=${other.username}`, { token: paused.token })).body).includes(other.id));
    assert.ok(JSON.stringify((await api.request('GET', `/community/members?q=${paused.username}`, { token: other.token })).body).includes(paused.id));
    const categoryId = (await prisma.category.findFirstOrThrow({ where: { name: 'House Parties', experienceSection: 'NIGHTLIFE' } })).id;
    const g = await api.request('POST', '/community/xp/gatherings', {
      token: host.token,
      body: { title: `R49P ${stamp}`, description: 'Good music, good people and the right vibes.', categoryId, startsAt: new Date(Date.now() + 5 * 86400_000).toISOString(), countryCode: 'TZ', city: 'Dar es Salaam', area: 'Masaki', ageRestriction: '', photos: ['/uploads/a.jpg'], coverIndex: 0 },
    });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    assert.equal((await api.request('POST', `/community/xp/gatherings/${g.body.slug}/rsvp`, { token: paused.token, body: { status: 'GOING' } })).status, 200);
    assert.ok((await api.request('POST', '/messages/start', { token: paused.token, body: { userId: other.id } })).status < 300);
    assert.equal((await api.request('PUT', '/social/me', { token: paused.token, body: { friendLocation: true } })).status, 403, 'friend distance opt-in');
    assert.equal((await api.request('PUT', '/nearby/settings', { token: paused.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } })).status, 403);
  });
});

/* ------------------------------------------------------- 3: trip page */

describe('trip page: travellers and reviews', () => {
  test('a traveller under 18 is not given to a visitor, and never with a country; hidden profiles are anonymous to everyone', async () => {
    const kid = await member('tpk', 14);
    const kid2 = await member('tpl', 15);
    const adult = await member('tpa', 30);
    const hiddenAdult = await member('tph', 31);
    await api.request('PATCH', '/me', { token: hiddenAdult.token, body: { profileVisibility: 'HIDDEN' } });
    const departure = await openDeparture('mikumi-adventure', 3);
    const book = async (m: M) => {
      const b = await api.request('POST', '/bookings', { token: m.token, body: { tripDateId: departure.id, travellers: 1, travellerDetails: [{ fullName: `${m.username} Traveller` }], paymentMethod: 'MOBILE_MONEY' } });
      assert.equal(b.status, 201, JSON.stringify(b.body));
      const row = await prisma.booking.findFirstOrThrow({ where: { userId: m.id, tripDateId: departure.id } });
      await prisma.booking.update({ where: { id: row.id }, data: { status: 'CONFIRMED' } });
      return row.id;
    };
    const kidBooking = await book(kid);
    await book(hiddenAdult);
    await prisma.review.create({ data: { tripId: departure.tripId, organizerId: departure.trip.organizerId, userId: kid.id, bookingId: kidBooking, rating: 5, body: `R49 kid review ${stamp}` } });
    type T = { id: string; name: string; country: string | null };
    const view = async (token?: string) => {
      const page = await api.request('GET', '/trips/mikumi-adventure', { token });
      assert.equal(page.status, 200);
      const review = (page.body.reviews as { body: string; author: T }[]).find((r) => r.body === `R49 kid review ${stamp}`);
      return { travellers: page.body.travellers as T[], review, raw: JSON.stringify(page.body) };
    };
    const visitor = await view();
    assert.ok(!visitor.raw.includes(kid.id) && !visitor.raw.includes(kid.username), 'visitor');
    assert.equal(visitor.review?.author.id, '');
    for (const viewer of [adult, kid2]) {
      const v = await view(viewer.token);
      const k = v.travellers.find((t) => t.id === kid.id);
      assert.ok(k, 'members see who travels');
      assert.equal(k!.country, null, 'never the country of someone under 18');
      assert.equal(v.review?.author.id, kid.id);
      assert.equal(v.review?.author.country, null);
      assert.ok(!v.raw.includes(hiddenAdult.id), 'a hidden profile is not linked');
      assert.ok(v.travellers.some((t) => t.id === '' && t.name === 'Traveller'), 'but shown as an anonymous traveller');
    }
  });

  test('place reviews: the country follows the reviewer’s location setting', async () => {
    const reviewer = await member('prv', 30);
    await prisma.user.update({ where: { id: reviewer.id }, data: { country: 'Kenya' } });
    await api.request('PATCH', '/me', { token: reviewer.token, body: { profileFields: { location: 'PRIVATE' } } });
    const place = await prisma.place.findFirstOrThrow({ where: { status: 'PUBLISHED' } });
    await prisma.placeReview.create({ data: { placeId: place.id, userId: reviewer.id, rating: 4, body: `R49 place review ${stamp} with enough words.`, status: 'PUBLISHED' } });
    const page = await api.request('GET', `/public/places/${place.slug}`);
    assert.equal(page.status, 200);
    const review = (page.body.reviews as { body: string; author: { country: string | null } }[]).find((r) => r.body.startsWith(`R49 place review ${stamp}`));
    assert.ok(review);
    assert.equal(review!.author.country, null);
  });
});

/* -------------------------------------------------- 4: message oracle */

describe('POST /messages/start never mentions an age and never shows a block', () => {
  test('a block and a missing member get one answer; someone under 18 who has not accepted gets the answer of any stranger who does not take messages', async () => {
    const adult = await member('moa', 30);
    const teen = await member('mot', 14);
    const blocker = await member('mob', 32);
    const kidBlocker = await member('mok', 15);
    const stranger = await member('mos', 33);
    for (const b of [blocker, kidBlocker]) await prisma.block.create({ data: { blockerId: b.id, blockedId: adult.id } });
    const start = async (userId: string) => {
      const r = await api.request('POST', '/messages/start', { token: adult.token, body: { userId } });
      return `${r.status} ${JSON.stringify(r.body)}`;
    };
    const missing = await start(`c${stamp}missing0000`);
    assert.equal(missing, '404 {"error":{"code":"not_found","message":"That member is not available."}}');
    for (const b of [blocker, kidBlocker]) assert.equal(await start(b.id), missing);
    assert.equal(await start(teen.id), await start(stranger.id), 'so the answer says nothing about age');
  });
});

/* ------------------------------------- 5 and 6: spaces and chats open to every age */

describe('member-made spaces are open to every age', () => {
  test('activities, groups, study groups and squads: anyone joins, and the person who runs it sees everyone', async () => {
    const adultHost = await member('sah', 30);
    const kidHost = await member('sbh', 15);
    const kid = await member('sak', 14);
    const adult = await member('saa', 25);
    for (const host of [adultHost, kidHost]) {
      const a = await activity(host);
      for (const m of [kid, adult]) assert.equal((await joinActivity(m, a.slug)).status, 201, m.username);
      const row = ((await api.request('GET', '/community/hosting', { token: host.token })).body as { id: string; participants: { user: { id: string } }[] }[]).find((r) => r.id === a.id)!;
      for (const m of [kid, adult]) assert.ok(row.participants.some((p) => p.user.id === m.id));
    }
    const slug = await communityGroup(adultHost, 'Open Group');
    const sg = await api.request('POST', '/community/study-groups', { token: adultHost.token, body: { name: `R49 Study ${stamp}`, subject: 'Mathematics', description: 'A study group for the age-safety tests, all welcome.' } });
    assert.ok(sg.status < 300, JSON.stringify(sg.body));
    const squad = await api.request('POST', '/gaming/groups', { token: adultHost.token, body: { kind: 'SQUAD', name: `R49 Squad ${stamp}` } });
    assert.equal(squad.status, 201, JSON.stringify(squad.body));
    for (const m of [kid, adult]) for (const path of [`/community/groups/${slug}/join`, `/community/xp/communities/${sg.body.slug}/join`, `/gaming/groups/${squad.body.slug}/join`]) {
      const r = await api.request('POST', path, { token: m.token, body: {} });
      assert.ok(r.status < 300, `${path}: ${JSON.stringify(r.body)}`);
    }
    for (const [viewer, path] of [[adultHost, 'members'], [adult, 'people'], [kid, 'people']] as const) {
      const body = JSON.stringify((await api.request('GET', `/community/xp/communities/${slug}/${path}`, { token: viewer.token })).body);
      for (const m of [kid, adult]) assert.ok(body.includes(m.id), `${viewer.username} sees ${m.username}`);
      assert.doesNotMatch(body, /dateOfBirth|ageGroup|ageCategory/);
    }
  });
});

describe('experience chats: members and authors are named to everyone in the chat, except hidden profiles', () => {
  test('every member sees who is there and who wrote, whatever their age; a hidden member is anonymous to all but the organiser', async () => {
    const organiser = await member('cho', 35);
    const kid = await member('chk', 14);
    const adult = await member('cha', 27);
    const hidden = await member('chh', 28);
    const a = await activity(organiser);
    for (const m of [kid, adult, hidden]) assert.equal((await joinActivity(m, a.slug)).status, 201, m.username);
    await api.request('PATCH', '/me', { token: hidden.token, body: { profileVisibility: 'HIDDEN' } });
    let chatId = '';
    for (const m of [kid, adult, hidden]) {
      const opened = await api.request('POST', '/experience-chats/open', { token: m.token, body: { subjectType: 'ACTIVITY', subjectId: a.id } });
      assert.equal(opened.status, 200, JSON.stringify(opened.body));
      chatId = opened.body.id;
    }
    assert.equal((await api.request('POST', `/experience-chats/${chatId}/messages`, { token: kid.token, body: { body: 'Hello from the kid' } })).status, 201);
    for (const viewer of [organiser, adult, kid]) {
      const view = await api.request('GET', `/experience-chats/${chatId}`, { token: viewer.token });
      const members = view.body.members as { id: string; name: string }[];
      for (const m of [kid, adult]) assert.ok(members.some((x) => x.id === m.id), `${viewer.username} sees ${m.username}`);
      assert.equal(members.some((x) => x.id === hidden.id), viewer === organiser);
      if (viewer !== organiser) assert.ok(members.some((x) => x.id.startsWith('hidden-') && x.name === 'Member'));
      const messages = await api.request('GET', `/experience-chats/${chatId}/messages`, { token: viewer.token });
      assert.equal((messages.body.items as { body: string; author: { id: string } }[]).find((x) => x.body === 'Hello from the kid')!.author.id, kid.id);
      assert.doesNotMatch(JSON.stringify([view.body, messages.body]), /dateOfBirth|ageGroup|ageCategory/);
    }
  });
});

/* ------------------------------------ 7: a corrected date of birth and chats */

describe('a corrected date of birth changes nobody’s friendships or chats', () => {
  test('private chats with friends and group chats stay as they were; the one-to-one rule applies from the new date', async () => {
    const mover = await member('ccm', 14);
    const kidFriend = await member('cck', 15);
    const kidHost = await member('cch', 15);
    const dm = await prisma.conversation.create({ data: { kind: 'DIRECT', title: 'Private conversation', directKey: [mover.id, kidFriend.id].sort().join(':'), requestStatus: 'ACCEPTED', requestedById: mover.id, members: { create: [{ userId: mover.id }, { userId: kidFriend.id }] } } });
    const a = await activity(kidHost);
    const chat = await prisma.conversation.create({ data: { subjectType: 'ACTIVITY', subjectId: a.id, title: a.title, members: { create: [{ userId: mover.id }, { userId: kidHost.id }] } } });
    const link = await prisma.connection.create({ data: { requesterId: mover.id, addresseeId: kidFriend.id, status: 'ACCEPTED', respondedAt: new Date() } });
    const r = await ownerSets(mover, day(30));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    for (const conversationId of [dm.id, chat.id]) assert.equal((await prisma.conversationMember.findFirstOrThrow({ where: { conversationId, userId: mover.id } })).leftAt, null);
    const send = () => api.request('POST', `/messages/${dm.id}/messages`, { token: mover.token, body: { body: 'hello' } });
    assert.equal((await send()).status, 201, 'still friends');
    const row = (await api.request('GET', '/social/friends', { token: kidFriend.token })).body.friends.find((f: { id: string }) => f.id === link.id);
    assert.equal(row.member.id, mover.id);
    await prisma.connection.delete({ where: { id: link.id } });
    assert.equal((await send()).status, 403, 'an adult who is not accepted cannot write');
  });
});
