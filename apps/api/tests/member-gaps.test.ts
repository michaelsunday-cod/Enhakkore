import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { prisma, startApi, type Api } from './helpers';

/**
 * Three rules between members: a blocked member cannot open the blocker's profile by username; a declined friend
 * request stays declined for 30 days; a recap is shared after the activity starts, by people recorded as there.
 */
let api: Api;
const stamp = Date.now().toString(36);
let n = 0;
type Who = { token: string; id: string; username: string };
const person = async (tag: string): Promise<Who> => {
  n += 1;
  const who = await api.register(`p3r${tag}${n}`);
  const username = `p3r${tag}${stamp}${n}`.slice(-20);
  await prisma.user.update({ where: { id: who.id }, data: { username } });
  return { token: who.token, id: who.id, username };
};
const call = (method: string, path: string, who?: Who, body?: unknown) => api.request(method, path, { ...(who ? { token: who.token } : {}), ...(body ? { body } : {}) });

before(async () => { api = await startApi(); });
after(async () => { await api.close(); });

describe('a profile opened by username', () => {
  const open = (of: Who, by?: Who) => call('GET', `/public/u/${of.username}`, by);

  test('a blocked member gets the answer for a profile that does not exist; it opens again after unblocking', async () => {
    const [ana, ben] = [await person('a'), await person('b')];
    assert.equal((await open(ana, ben)).status, 200);
    assert.equal((await call('POST', '/community/blocks', ana, { userId: ben.id })).status, 201);
    const refused = await open(ana, ben);
    const nobody = await call('GET', `/public/u/nobody${stamp}`, ben);
    assert.equal(refused.status, 404);
    assert.deepEqual(refused.body, nobody.body);
    assert.equal((await call('DELETE', `/community/blocks/${ben.id}`, ana)).status, 200);
    assert.equal((await open(ana, ben)).status, 200);
  });

  test('the member who blocked can still open the other’s profile to unblock; others and visitors are unaffected', async () => {
    const [ana, ben, cy] = [await person('a'), await person('b'), await person('c')];
    await call('POST', '/community/blocks', ana, { userId: ben.id });
    assert.equal((await open(ben, ana)).body.id, ben.id);
    assert.equal((await open(ana, cy)).status, 200);
    assert.equal((await open(ana, ana)).status, 200);
    const visitor = await open(ana);
    assert.equal(visitor.status, 200);
    assert.equal(visitor.body.id, undefined);
  });
});

describe('a declined friend request', () => {
  const DAY = 86_400_000;
  const row = (from: Who, to: Who) => prisma.connection.findUnique({ where: { requesterId_addresseeId: { requesterId: from.id, addresseeId: to.id } } });
  const notices = (to: Who) => prisma.notification.count({ where: { userId: to.id, type: { in: ['FRIEND_REQUEST', 'ANNOUNCEMENT'] } } });
  const ways = [
    { name: 'friends', send: '/social/friends', one: '/social/friends' },
    { name: 'connections', send: '/community/connections', one: '/community/connections' },
  ];
  async function declined(way: (typeof ways)[number]) {
    const [ben, ana] = [await person('s'), await person('d')];
    const sent = await call('POST', way.send, ben, { userId: ana.id });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await call('POST', `${way.one}/${sent.body.id}/respond`, ana, { accept: false })).status, 200);
    return { ben, ana, id: sent.body.id as string };
  }

  for (const way of ways) {
    test(`${way.name}: cancelling it and asking again does not reach the other person`, async () => {
      const { ben, ana, id } = await declined(way);
      const before = await notices(ana);
      const cancelled = await call('DELETE', `${way.one}/${id}`, ben);
      assert.equal(cancelled.status, 200);
      assert.deepEqual(cancelled.body, { ok: true }, 'the same answer as for any cancel');
      for (const again of ways) await call('POST', again.send, ben, { userId: ana.id });
      assert.equal((await row(ben, ana))?.status, 'DECLINED');
      assert.equal(await notices(ana), before);
      assert.equal((await call('GET', '/social/friends', ana)).body.incoming.length, 0);
    });

    test(`${way.name}: an open request can still be cancelled and a friend removed, by either person; not by a third`, async () => {
      const [ben, ana, cy] = [await person('s'), await person('d'), await person('x')];
      const first = await call('POST', way.send, ben, { userId: ana.id });
      assert.equal((await call('DELETE', `${way.one}/${first.body.id}`, cy)).status, 404);
      assert.equal((await call('DELETE', `${way.one}/${first.body.id}`, ben)).status, 200);
      assert.equal(await row(ben, ana), null);
      for (const who of [ben, ana]) {
        const sent = await call('POST', way.send, ben, { userId: ana.id });
        assert.equal((await call('POST', `${way.one}/${sent.body.id}/respond`, ana, { accept: true })).status, 200);
        assert.equal((await call('DELETE', `${way.one}/${sent.body.id}`, who)).status, 200);
        assert.equal(await row(ben, ana), null);
      }
    });
  }

  test('the sender blocking and unblocking does not clear it either', async () => {
    const { ben, ana } = await declined(ways[0]!);
    const before = await notices(ana);
    await call('POST', '/community/blocks', ben, { userId: ana.id });
    await call('DELETE', `/community/blocks/${ana.id}`, ben);
    await call('POST', '/social/friends', ben, { userId: ana.id });
    assert.equal((await row(ben, ana))?.status, 'DECLINED');
    assert.equal(await notices(ana), before);
  });

  test('a block still ends a friendship and an open request', async () => {
    for (const accept of [true, false]) {
      const [ben, ana] = [await person('s'), await person('d')];
      const sent = await call('POST', '/social/friends', ben, { userId: ana.id });
      if (accept) await call('POST', `/social/friends/${sent.body.id}/respond`, ana, { accept: true });
      await call('POST', '/community/blocks', ana, { userId: ben.id });
      assert.equal(await row(ben, ana), null);
    }
  });

  test('after 30 days it can be asked again, and the person who declined can ask at any time', async () => {
    const late = await declined(ways[0]!);
    await call('DELETE', `/social/friends/${late.id}`, late.ben);
    await prisma.connection.update({ where: { id: late.id }, data: { respondedAt: new Date(Date.now() - 31 * DAY) } });
    await call('POST', '/social/friends', late.ben, { userId: late.ana.id });
    assert.equal((await row(late.ben, late.ana))?.status, 'PENDING');

    const other = await declined(ways[0]!);
    const sent = await call('POST', '/social/friends', other.ana, { userId: other.ben.id });
    assert.equal(sent.body.status, 'PENDING');
    assert.equal((await call('POST', `/social/friends/${sent.body.id}/respond`, other.ben, { accept: true })).body.status, 'ACCEPTED');
  });
});

describe('who can share a recap', () => {
  const HOUR = 3_600_000;
  const NOT_STARTED = /after it starts/;
  const NOT_MARKED = /has not marked who was there/;
  const media = () => [{ url: `https://res.cloudinary.com/demo/image/upload/v1/enhakkore/recaps/p3${stamp}${n}.jpg`, kind: 'IMAGE' }];
  async function setup(startsAt: Date | null) {
    const [org, ana] = [await person('o'), await person('a')];
    const act = await prisma.activity.create({ data: { slug: `p3r-${stamp}-${n}`, title: `Walk ${stamp} ${n}`, description: 'A walk.', organiserName: 'Org', organiserUserId: org.id, status: 'PUBLISHED', startsAt } });
    const joined = await prisma.activityParticipant.create({ data: { activityId: act.id, userId: ana.id, status: 'APPROVED' } });
    return { org, ana, act, joined };
  }
  /** The button's question and a direct publish must always agree. */
  async function may(who: Who, activityId: string, reason?: RegExp) {
    const asked = (await call('GET', `/recaps/eligibility/${activityId}`, who)).body;
    const sent = await call('POST', '/recaps', who, { activityId, caption: 'A good walk', media: media() });
    assert.equal(sent.status, asked.canPost ? 201 : 403, JSON.stringify([asked, sent.body]));
    if (reason) { assert.match(asked.reason, reason); assert.match(JSON.stringify(sent.body), reason); }
    return asked.canPost as boolean;
  }
  const mark = (org: Who, activityId: string, userId: string, attended: boolean) => call('POST', `/recaps/attendance/${activityId}`, org, { userId, attended });

  test('nobody before it starts, not even the host or someone already marked', async () => {
    const { org, ana, act } = await setup(new Date(Date.now() + 72 * HOUR));
    assert.equal(await may(ana, act.id, NOT_STARTED), false);
    assert.equal((await mark(org, act.id, ana.id, true)).status, 200);
    assert.equal(await may(ana, act.id, NOT_STARTED), false);
    assert.equal(await may(org, act.id, NOT_STARTED), false);
  });

  test('after it starts: the host, and people the host marked as there, until the mark is removed', async () => {
    const { org, ana, act } = await setup(new Date(Date.now() - HOUR));
    assert.equal(await may(org, act.id), true);
    assert.equal(await may(ana, act.id, NOT_MARKED), false);
    await mark(org, act.id, ana.id, true);
    assert.equal(await may(ana, act.id), true);
    await mark(org, act.id, ana.id, false);
    assert.equal(await may(ana, act.id, NOT_MARKED), false);
    assert.equal(await prisma.activityRecap.count({ where: { activityId: act.id, userId: ana.id, status: 'PUBLISHED' } }), 1, 'the recap already shared stays');
    assert.equal(await may(await person('z'), act.id, /people who joined/), false);
  });

  test('a scanned pass counts, an unscanned one does not', async () => {
    const { ana, act, joined } = await setup(new Date(Date.now() - HOUR));
    const pass = await prisma.pass.create({ data: { reference: `P3${stamp}${n}`, token: `p3${stamp}${n}xyz`, userId: ana.id, subjectType: 'ACTIVITY_PARTICIPANT', subjectId: joined.id, listingType: 'ACTIVITY', listingId: act.id, title: act.title, holderName: 'Ana', status: 'VALID' } as never });
    assert.equal(await may(ana, act.id, NOT_MARKED), false);
    await prisma.pass.update({ where: { id: pass.id }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });
    assert.equal(await may(ana, act.id), true);
  });

  test('marked as there on one date of a repeating activity counts, and the recap says Attended', async () => {
    const { act } = await setup(new Date(Date.now() - 48 * HOUR));
    const ben = await person('r');
    const session = await prisma.activitySession.create({ data: { activityId: act.id, startsAt: new Date(Date.now() - 24 * HOUR) } });
    const place = await prisma.sessionRegistration.create({ data: { sessionId: session.id, userId: ben.id } });
    assert.equal(await may(ben, act.id, NOT_MARKED), false);
    await prisma.sessionRegistration.update({ where: { id: place.id }, data: { attended: true } });
    assert.equal(await may(ben, act.id), true);
    const shown = (await call('GET', `/recaps?activity=${act.slug}`, ben)).body.items;
    assert.deepEqual(shown.map((r: { attended: boolean }) => r.attended), [true]);
  });

  test('an activity without a date is not held back by the start rule; being there is still needed', async () => {
    const { org, ana, act } = await setup(null);
    assert.equal(await may(ana, act.id, NOT_MARKED), false);
    await mark(org, act.id, ana.id, true);
    assert.equal(await may(ana, act.id), true);
  });

  test('a cancelled activity takes no new recaps, from the host or people marked as there; a completed one does', async () => {
    const CANCELLED = /was cancelled/;
    const { org, ana, act } = await setup(new Date(Date.now() - HOUR));
    await mark(org, act.id, ana.id, true);
    assert.equal(await may(ana, act.id), true);
    const status = (to: string) => prisma.activity.update({ where: { id: act.id }, data: { status: to } });
    await status('CANCELLED');
    assert.equal(await may(ana, act.id, CANCELLED), false);
    assert.equal(await may(org, act.id, CANCELLED), false);
    assert.equal(await prisma.activityRecap.count({ where: { activityId: act.id, status: 'PUBLISHED' } }), 1, 'the recap already shared stays');
    for (const open of ['COMPLETED', 'FULL', 'PAUSED', 'PUBLISHED']) {
      await status(open);
      assert.equal(await may(ana, act.id), true, open);
    }
  });

  test('when one date of a repeating activity is cancelled, people who were there on another date can still share', async () => {
    const { act } = await setup(new Date(Date.now() - 72 * HOUR));
    const ben = await person('q');
    const date = (hoursAgo: number, status: string) => prisma.activitySession.create({ data: { activityId: act.id, startsAt: new Date(Date.now() - hoursAgo * HOUR), status } });
    const held = await date(48, 'SCHEDULED');
    await date(24, 'CANCELLED');
    await prisma.sessionRegistration.create({ data: { sessionId: held.id, userId: ben.id, attended: true } });
    assert.equal(await may(ben, act.id), true);
  });
});
