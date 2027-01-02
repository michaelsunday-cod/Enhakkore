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
