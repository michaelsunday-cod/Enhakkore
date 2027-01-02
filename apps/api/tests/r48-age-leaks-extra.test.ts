import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ageGroup } from '@enhakkore/shared';
import { mayPrivatelyMessage, openProfileWhere } from '../src/services/ageSafety';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';

/**
 * Round 48, updated on 1 January 2027 for the member safety rules (docs/nearby/AGE_SAFETY_POLICY.md):
 * gaming sessions and gatherings are open to every age, an event's own age limit still holds, a visitor is
 * never given the name of someone under 18, a refusal never shows a block, and first dates of birth.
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

type M = { token: string; id: string; username: string };
async function member(prefix: string, age: number | null, opts: { visible?: boolean } = {}): Promise<M> {
  counter += 1;
  const username = `${prefix}_${stamp}${counter}`.toLowerCase().slice(0, 20);
  const r = await api.request('POST', '/auth/register', {
    body: { name: `${prefix} Person`, email: `${prefix}-x48-${stamp}-${counter}@test.local`, password: 'TestPass-123', acceptedTerms: true, country: 'Tanzania', city: 'Dar es Salaam', dateOfBirth: age === null ? '1995-05-10' : day(age), username },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.user.id as string;
  if (age === null) await prisma.user.update({ where: { id }, data: { dateOfBirth: null } });
  const m = { token: r.body.token as string, id, username };
  if (opts.visible !== false) assert.equal((await api.request('PATCH', '/me', { token: m.token, body: { profileVisibility: 'MEMBERS' } })).status, 200);
  return m;
}

const session = (token: string, capacity: number, mode: 'ONLINE' | 'PHYSICAL' = 'PHYSICAL') =>
  api.request('POST', '/gaming/sessions', {
    token,
    body: { title: `S48 ${stamp} ${(counter += 1)}`, game: 'EA FC', platform: 'PlayStation', mode, startsAt: new Date(Date.now() + 86400_000).toISOString(), capacity, ...(mode === 'PHYSICAL' ? { location: 'Mlimani City food court' } : {}) },
  });

async function gathering(host: M, ageRestriction = '') {
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { name: 'Brunches', experienceSection: 'NIGHTLIFE' } })).id;
  const r = await api.request('POST', '/community/xp/gatherings', {
    token: host.token,
    body: { title: `G48 ${stamp} ${(counter += 1)}`, description: 'Good music, good people and the right vibes.', categoryId, startsAt: new Date(Date.now() + 5 * 86400_000).toISOString(), countryCode: 'TZ', city: 'Dar es Salaam', area: 'Masaki', ageRestriction, photos: ['/uploads/a.jpg'], coverIndex: 0 },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.slug as string;
}
const rsvp = (m: M, slug: string, status = 'GOING') => api.request('POST', `/community/xp/gatherings/${slug}/rsvp`, { token: m.token, body: { status } });

before(async () => {
  api = await startApi();
  adminToken = await api.login(ACCOUNTS.admin);
});
after(async () => api.close());

describe('gaming sessions are open to every age', () => {
  test('anyone can join a session for more than two; a session for two follows the one-to-one rule', async () => {
    const kid = await member('x1k', 14);
    const kid2 = await member('x1l', 15);
    const adult = await member('x1a', 30);
    for (const [host, guest] of [[kid, adult], [adult, kid], [kid, kid2]] as const) {
      const made = await session(host.token, 6);
      assert.equal(made.status, 201, JSON.stringify(made.body));
      assert.equal((await api.request('POST', `/gaming/sessions/${made.body.slug}/join`, { token: guest.token })).status, 200);
    }
    const two = await session(kid.token, 2);
    const join = () => api.request('POST', `/gaming/sessions/${two.body.slug}/join`, { token: adult.token });
    const refused = await join();
    assert.equal(refused.status, 404);
    assert.equal(refused.body.error.message, 'That session is not available.', 'and nothing about why');
    assert.equal(await prisma.gamingSessionPlayer.count({ where: { session: { slug: two.body.slug }, userId: adult.id } }), 0);
    await prisma.follow.create({ data: { followerId: kid.id, followingId: adult.id } });
    assert.equal((await join()).status, 200);
  });

  test('lists and pages: everyone finds the session; members see who plays; a visitor sees no name of someone under 18', async () => {
    const kid = await member('x2k', 14);
    const kid2 = await member('x2l', 14);
    const adult = await member('x2a', 30);
    const made = await session(kid.token, 6);
    await api.request('POST', `/gaming/sessions/${made.body.slug}/join`, { token: kid2.token });
    for (const token of [undefined, adult.token, kid2.token]) {
      const list = (await api.request('GET', '/public/gaming/sessions', { token })).body.items as { slug: string }[];
      const row = list.find((x) => x.slug === made.body.slug);
      assert.ok(row);
      const page = await api.request('GET', `/public/gaming/sessions/${made.body.slug}`, { token });
      assert.equal(page.status, 200);
      const text = JSON.stringify([row, page.body]);
      assert.equal(text.includes(kid.username) && text.includes(kid2.username), !!token);
      if (!token) assert.ok(!text.includes(kid.username) && !text.includes(kid2.username));
      assert.doesNotMatch(text, /dateOfBirth|ageGroup|ageCategory/);
    }
  });
});

describe('Social & Nightlife: age restrictions and guest lists', () => {
  test('ageRestriction is enforced on RSVP (unknown date of birth refused); Not going is always allowed', async () => {
    const host = await member('x3h', 30);
    const kid = await member('x3k', 14);
    const seventeen = await member('x3s', 17);
    const twenty = await member('x3t', 20);
    const unknown = await member('x3u', null);
    const slug18 = await gathering(host, '18+');
    const kidR = await rsvp(kid, slug18);
    assert.equal(kidR.status, 403);
    assert.equal(kidR.body.error.code, 'age_restricted');
    assert.equal((await rsvp(kid, slug18, 'MAYBE')).status, 403);
    assert.equal((await rsvp(seventeen, slug18)).status, 403);
    const unknownR = await rsvp(unknown, slug18);
    assert.equal(unknownR.status, 403);
    assert.equal(unknownR.body.error.code, 'dob_required');
    assert.equal((await rsvp(twenty, slug18)).status, 200);
    assert.equal((await rsvp(kid, slug18, 'NOT_GOING')).status, 200);
    assert.equal(await prisma.gatheringRsvp.count({ where: { gathering: { slug: slug18 }, userId: kid.id, status: { in: ['GOING', 'MAYBE'] } } }), 0);
    const slug16 = await gathering(host, '16+');
    assert.equal((await rsvp(kid, slug16)).status, 403);
    assert.equal((await rsvp(seventeen, slug16)).status, 200);
    const open = await gathering(host, '');
    assert.equal((await rsvp(unknown, open)).status, 200, 'no restriction: no date of birth needed');
  });

  test('gatherings are open to every age; members see the guests and the host; a visitor is given no name of someone under 18', async () => {
    const host = await member('x4h', 30);
    const kid = await member('x4k', 14);
    const kid2 = await member('x4l', 15);
    const adult = await member('x4a', 25);
    const slug = await gathering(host, '');
    for (const m of [kid, adult]) assert.equal((await rsvp(m, slug)).status, 200);
    const kidSlug = await gathering(kid, '');
    assert.equal((await rsvp(adult, kidSlug)).status, 200);
    for (const viewer of [adult, kid2]) {
      const page = await api.request('GET', `/public/xp/gatherings/${slug}`, { token: viewer.token });
      const names = (page.body.guests as { username: string }[]).map((g) => g.username);
      assert.ok(names.includes(kid.username) && names.includes(adult.username));
      assert.equal(page.body.gathering.host.username, host.username);
      assert.equal((await api.request('GET', `/public/xp/gatherings/${kidSlug}`, { token: viewer.token })).body.gathering.host.username, kid.username);
    }
    for (const path of [slug, kidSlug]) {
      const open = await api.request('GET', `/public/xp/gatherings/${path}`);
      assert.equal(open.status, 200);
      assert.ok(!JSON.stringify(open.body).includes(kid.username), 'visitor');
    }
  });
});

describe('the 14-day pause covers Nearby only', () => {
  test('following, guild and friend game invitations go on for both sides; Nearby and a nearby game invitation wait', async () => {
    const mover = await member('x5m', 30);
    const peer = await member('x5p', 30);
    await prisma.user.update({ where: { id: mover.id }, data: { ageCategoryChangedAt: new Date() } });
    assert.equal((await api.request('POST', `/social/follows/${peer.id}`, { token: mover.token })).status, 201);
    assert.equal((await api.request('POST', `/social/follows/${mover.id}`, { token: peer.token })).status, 201);
    const guild = await api.request('POST', '/gaming/groups', { token: mover.token, body: { kind: 'GUILD', name: `Guild48 ${stamp}`, game: 'Free Fire' } });
    assert.equal(guild.status, 201, JSON.stringify(guild.body));
    assert.equal((await api.request('POST', `/gaming/groups/${guild.body.slug}/invite`, { token: mover.token, body: { username: peer.username } })).status, 200);
    await prisma.connection.create({ data: { requesterId: mover.id, addresseeId: peer.id, status: 'ACCEPTED', respondedAt: new Date() } });
    assert.equal((await api.request('POST', '/gaming/invites', { token: mover.token, body: { kind: 'FRIENDS', game: 'EA FC', platform: 'PlayStation', slotsNeeded: 1 } })).status, 201);
    const near = await api.request('POST', '/gaming/invites', { token: mover.token, body: { kind: 'NEARBY', game: 'EA FC', platform: 'PlayStation', slotsNeeded: 1, minutes: 10 } });
    assert.equal(near.status, 403);
    const on = await api.request('PUT', '/nearby/settings', { token: mover.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } });
    assert.equal(on.status, 403);
  });
});

describe('activity participants (/experience-chats/subject/people)', () => {
  test('participants see each other whatever their age, except a hidden profile; the organiser sees everyone', async () => {
    const host = await member('x6h', 35);
    const adult = await member('x6a', 30);
    const kid = await member('x6k', 14);
    await prisma.user.update({ where: { id: kid.id }, data: { profileVisibility: 'HIDDEN' } });
    const kid2 = await member('x6l', 15);
    counter += 1;
    const a = await prisma.activity.create({ data: { slug: `x48-act-${stamp}-${counter}`, title: `Walk ${stamp}`, description: 'A walk.', organiserName: 'Host', organiserUserId: host.id, status: 'PUBLISHED', chatEnabled: true, startsAt: new Date(Date.now() + 3 * 86_400_000) } });
    for (const m of [adult, kid, kid2]) await prisma.activityParticipant.create({ data: { activityId: a.id, userId: m.id, status: 'APPROVED', attendedAt: new Date() } });
    const ids = async (m: M) => {
      const r = await api.request('GET', `/experience-chats/subject/people?type=ACTIVITY&id=${a.id}`, { token: m.token });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return (r.body.items as { id: string }[]).map((p) => p.id);
    };
    const adultSees = await ids(adult);
    assert.ok(!adultSees.includes(kid.id) && adultSees.includes(kid2.id));
    const kidSees = await ids(kid2);
    assert.ok(kidSees.includes(adult.id));
    assert.ok(!kidSees.includes(kid.id), 'a hidden profile is not listed to other participants');
    assert.ok((await ids(kid)).includes(kid.id), 'a member always sees themselves');
    const hostSees = await ids(host);
    for (const m of [adult, kid, kid2]) assert.ok(hostSees.includes(m.id), 'the organiser sees every participant');
  });
});

describe('profiles without a valid date of birth', () => {
  test('are ordinary open profiles', async () => {
    const unknown = await member('x7u', null);
    const adult = await member('x7a', 30);
    assert.equal((await api.request('GET', `/public/u/${unknown.username}`)).status, 200);
    assert.equal((await api.request('GET', `/public/u/${unknown.username}`, { token: adult.token })).status, 200);
    assert.equal((await api.request('GET', `/community/members/${unknown.id}`, { token: adult.token })).status, 200);
    assert.equal((await api.request('GET', `/community/members/${unknown.id}`, { token: unknown.token })).status, 200);
    assert.equal((await api.request('GET', `/public/u/${unknown.username}`, { token: unknown.token })).status, 200);
    assert.equal((await api.request('GET', `/community/members/${unknown.id}`, { token: adminToken })).status, 200);
    // A valid adult profile is unchanged.
    assert.equal((await api.request('GET', `/public/u/${adult.username}`)).status, 200);
  });
});

describe('oracles: a block is indistinguishable from a missing member, at any age', () => {
  test('friend request, follow, invitations and guild invitation give identical answers', async () => {
    const adult = await member('x8a', 30);
    const ghostName = `ghost_${stamp}`;
    const ghostId = `ghost-id-${stamp}`;
    const community = await prisma.community.findFirstOrThrow({ where: { status: 'PUBLISHED' } });
    const guild = await api.request('POST', '/gaming/groups', { token: adult.token, body: { kind: 'GUILD', name: `Guild48o ${stamp}`, game: 'Free Fire' } });
    assert.equal(guild.status, 201, JSON.stringify(guild.body));
    const ask = async (id: string, username: string) => {
      const out = [
        await api.request('POST', '/social/friends', { token: adult.token, body: { username } }),
        await api.request('POST', '/social/friends', { token: adult.token, body: { userId: id } }),
        await api.request('POST', '/community/connections', { token: adult.token, body: { userId: id } }),
        await api.request('POST', `/social/follows/${id}`, { token: adult.token }),
        await api.request('POST', '/community/invites', { token: adult.token, body: { subjectType: 'COMMUNITY', subjectId: community.id, usernames: [username] } }),
        await api.request('POST', `/gaming/groups/${guild.body.slug}/invite`, { token: adult.token, body: { username } }),
      ];
      return out.map((r) => JSON.parse(JSON.stringify([r.status, r.body]).split(username).join('NAME')));
    };
    const ghost = await ask(ghostId, ghostName);
    const relation = async (who: M) => JSON.stringify((await api.request('GET', `/social/relationship/${who.id}`, { token: adult.token })).body).split(who.username).join('NAME');
    const ordinary = await relation(await member('x8s', 30));
    for (const age of [14, 30]) {
      const blocker = await member('x8k', age);
      await prisma.block.create({ data: { blockerId: blocker.id, blockedId: adult.id } });
      assert.deepEqual(await ask(blocker.id, blocker.username), ghost, `age ${age}`);
      assert.equal(await prisma.notification.count({ where: { userId: blocker.id } }), 0, 'and they are told nothing');
      assert.equal(await relation(blocker), ordinary, 'their page looks like any other member’s, so the block does not show');
    }
    const kid = await member('x8q', 14);
    assert.equal((await api.request('GET', `/social/relationship/${kid.id}`, { token: adult.token })).body.canConnect, true);
  });
});

describe('community pages and recap comments', () => {
  test('community page: everyone is listed to members; a private city is never shown; a visitor is not given the name of someone under 18', async () => {
    const kid = await member('x9k', 14);
    const adult = await member('x9a', 30);
    const adultPrivate = await member('x9p', 31);
    await api.request('PATCH', '/me', { token: adultPrivate.token, body: { profileFields: { location: 'PRIVATE' } } });
    const community = await prisma.community.findFirstOrThrow({ where: { status: 'PUBLISHED', accessType: 'FREE', isDemo: false } });
    await prisma.communityMember.create({ data: { communityId: community.id, userId: kid.id, status: 'ACTIVE', role: 'MODERATOR' } });
    await prisma.communityMember.create({ data: { communityId: community.id, userId: adultPrivate.id, status: 'ACTIVE' } });
    const page = await api.request('GET', `/public/communities/${community.slug}`, { token: adult.token });
    const members = page.body.members as { id: string; city: string | null }[];
    assert.equal(members.find((m) => m.id === kid.id)?.city, null);
    const priv = members.find((m) => m.id === adultPrivate.id);
    assert.ok(priv, 'a same-category member is listed');
    assert.equal(priv!.city, null, 'private location hidden');
    assert.ok((page.body.organisers as { name: string }[]).some((o) => o.name === `@${kid.username}`));
    const anon = await api.request('GET', `/public/communities/${community.slug}`);
    assert.ok(!(anon.body.organisers as { name: string }[]).some((o) => o.name === `@${kid.username}`), 'not to signed-out visitors');
    // People list for members (xp) also respects a private location.
    await prisma.communityMember.create({ data: { communityId: community.id, userId: adult.id, status: 'ACTIVE' } });
    const people = await api.request('GET', `/community/xp/communities/${community.slug}/people`, { token: adult.token });
    assert.equal(people.status, 200, JSON.stringify(people.body));
    assert.equal((people.body.items as { id: string; city: string | null }[]).find((m) => m.id === adultPrivate.id)?.city ?? null, null);
    await prisma.communityMember.deleteMany({ where: { communityId: community.id, userId: { in: [kid.id, adult.id, adultPrivate.id] } } });
  });

  test('recap comments by someone under 18 are shown to members and not to signed-out visitors', async () => {
    const author = await member('xak', 30);
    const kid = await member('xal', 14);
    const adult = await member('xam', 29);
    // A public author, so signed-out visitors may open the recap at all.
    await prisma.user.update({ where: { id: author.id }, data: { profileVisibility: 'PUBLIC' } });
    const activity = await prisma.activity.findFirstOrThrow({ where: { status: 'PUBLISHED' } });
    await prisma.activity.update({ where: { id: activity.id }, data: { isDemo: false } });
    const recap = await prisma.activityRecap.create({ data: { activityId: activity.id, userId: author.id, caption: 'Day out', media: JSON.stringify([{ url: '/uploads/y.jpg', kind: 'IMAGE' }]) } });
    await prisma.recapComment.create({ data: { recapId: recap.id, userId: kid.id, body: 'so fun' } });
    await prisma.recapComment.create({ data: { recapId: recap.id, userId: adult.id, body: 'great' } });
    for (const token of [undefined, adult.token]) {
      const r = await api.request('GET', `/recaps/${recap.id}/comments`, { token });
      assert.equal(r.status, 200);
      const names = (r.body as { author: { username: string } }[]).map((c) => c.author.username);
      assert.equal(names.includes(kid.username), !!token);
      assert.ok(names.includes(adult.username));
    }
  });
});

describe('date of birth: concurrent first writes', () => {
  test('the same first date sent many times at once is saved once, and every request succeeds', async () => {
    const legacy = await member('xbd', null);
    const results = await Promise.all(Array.from({ length: 6 }, () => api.request('PATCH', '/me', { token: legacy.token, body: { dateOfBirth: day(30) } })));
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
    const audits = await prisma.auditLog.count({ where: { entityId: legacy.id, summary: { contains: 'Date of birth added by the member' } } });
    assert.equal(audits, 1);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
    assert.equal(ageGroup(row.dateOfBirth), 'SIXTEEN_PLUS');
    assert.equal(row.ageCategoryChangedAt, null);
  });

  test('mixed first dates at once: exactly one wins, the others get 409 dob_locked', async () => {
    const legacy = await member('xbe', null);
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => api.request('PATCH', '/me', { token: legacy.token, body: { dateOfBirth: i % 2 ? day(14) : day(30) } })));
    const row = await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
    const winning = row.dateOfBirth!.toISOString().slice(0, 10);
    for (const [i, r] of results.entries()) {
      const sent = i % 2 ? day(14) : day(30);
      if (sent === winning) assert.equal(r.status, 200);
      else {
        assert.equal(r.status, 409, JSON.stringify(r.body));
        assert.equal(r.body.error.code, 'dob_locked');
      }
    }
    assert.equal(row.ageCategoryChangedAt, null);
  });
});

describe('a block closes a private profile again', () => {
  test('someone under 18 follows an adult, then either of them blocks the other: the profile closes', async () => {
    const kid = await member('x9k', 15);
    const adult = await member('x9a', 30);
    await prisma.user.update({ where: { id: kid.id }, data: { headline: `Blockwords${stamp}`, city: 'Arusha' } });
    assert.equal((await api.request('POST', `/social/follows/${adult.id}`, { token: kid.token })).status, 201);
    const card = async () => (await api.request('GET', `/public/u/${kid.username}`, { token: adult.token })).body;
    assert.equal((await card()).headline, `Blockwords${stamp}`, 'open while they follow the adult');
    for (const [from, to] of [[kid, adult], [adult, kid]] as const) {
      assert.equal((await api.request('POST', '/community/blocks', { token: from.token, body: { userId: to.id } })).status, 201);
      // Someone who was blocked gets no profile at all; someone who blocked keeps the private card, with Unblock on it.
      const answer = await api.request('GET', `/public/u/${kid.username}`, { token: adult.token });
      assert.equal(answer.status, from === kid ? 404 : 200);
      const closed = answer.body;
      assert.equal(closed.private ?? false, from !== kid);
      assert.equal(closed.headline ?? null, null);
      assert.equal(closed.city ?? null, null);
      // Nor does a list that looks for open profiles find them by what the card hides.
      assert.equal(await prisma.user.count({ where: { AND: [{ id: kid.id }, openProfileWhere(adult.id)] } }), 0);
      assert.equal(await mayPrivatelyMessage(adult.id, kid.id), false);
      assert.equal((await api.request('DELETE', `/community/blocks/${to.id}`, { token: from.token })).status, 200);
    }
    assert.equal(await prisma.user.count({ where: { AND: [{ id: kid.id }, openProfileWhere(adult.id)] } }), 1);
  });
});
