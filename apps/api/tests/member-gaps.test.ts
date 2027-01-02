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
