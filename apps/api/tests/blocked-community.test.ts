import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { startApi, type Api } from './helpers';

/** Approved 1 January 2027: someone you have blocked cannot join a free community you created. */
let api: Api;
const s = Date.now().toString(36);
type Who = { id: string; token: string };
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.close();
  await prisma.$disconnect();
});

const block = async (from: Who, userId: string) => assert.ok((await api.request('POST', '/community/blocks', { token: from.token, body: { userId } })).status < 300);
const unblock = (from: Who, userId: string) => prisma.block.deleteMany({ where: { blockerId: from.id, blockedId: userId } });
const people = (...names: string[]) => Promise.all(names.map((n) => api.register(`bc${n}`))) as Promise<Who[]>;
const community = (slug: string, creator: string | null, extra = {}) =>
  prisma.community.create({ data: { slug: `${slug}-${s}`, name: `Walkers ${slug}`, description: 'We walk.', status: 'PUBLISHED', accessType: 'FREE', chatEnabled: true, createdById: creator, ...(creator ? { members: { create: { userId: creator, role: 'ADMIN', status: 'ACTIVE' } } } : {}), ...extra } as never });
/** The three ways in: the community page, the app's page, and the group route. */
const doors = (slug: string) => [`/community/communities/${slug}/join`, `/community/xp/communities/${slug}/join`, `/community/groups/${slug}/join`];
const ask = (path: string, who: Who) => api.request('POST', path, { token: who.token, body: {} });
const row = (communityId: string, userId: string) => prisma.communityMember.findUnique({ where: { communityId_userId: { communityId, userId } } });

test('someone the creator blocked cannot join their free community by any door, and is not told why', async () => {
  const [host, blocked, guest] = await people('h', 'b', 'g');
  const c = await community('open', host!.id);
  await block(host!, blocked!.id);
  for (const path of doors(c.slug)) {
    const r = await ask(path, blocked!);
    assert.equal(r.status, 404, path);
    assert.doesNotMatch(JSON.stringify(r.body), /block/i);
  }
  assert.equal(await row(c.id, blocked!.id), null);
  assert.equal((await ask(doors(c.slug)[0]!, guest!)).body.status, 'ACTIVE', 'everyone else still gets in');

  await unblock(host!, blocked!.id);
  assert.equal((await ask(doors(c.slug)[0]!, blocked!)).body.status, 'ACTIVE', 'unblocking opens it again');
});

test('someone already in keeps their place, and cannot come back after leaving', async () => {
  const [host, member] = await people('h2', 'm2');
  const c = await community('kept', host!.id);
  assert.equal((await ask(doors(c.slug)[0]!, member!)).body.status, 'ACTIVE');
  await block(host!, member!.id);
  for (const path of doors(c.slug)) assert.equal((await ask(path, member!)).body.status, 'ACTIVE', path);
  await prisma.communityMember.update({ where: { communityId_userId: { communityId: c.id, userId: member!.id } }, data: { status: 'LEFT' } });
  for (const path of doors(c.slug)) assert.equal((await ask(path, member!)).status, 404, path);
  assert.equal((await row(c.id, member!.id))!.status, 'LEFT');
});

test('a group does not let them in by the side, and no group is started before they are refused', async () => {
  const [host, other, blocked] = await people('h3', 'o3', 'b3');
  const parent = await community('parent', host!.id);
  const group = await community('group', other!.id, { kind: 'GROUP', parentId: parent.id });
  await block(host!, blocked!.id);
  for (const path of doors(group.slug)) assert.equal((await ask(path, blocked!)).status, 404, path);
  const name = `Side door ${s}`;
  const made = await api.request('POST', `/community/xp/communities/${parent.slug}/groups`, { token: blocked!.token, body: { name, summary: 'Evening walks for everyone nearby.', coverImage: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee', logoUrl: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee', joinMode: 'INSTANT' } });
  assert.equal(made.status, 404, JSON.stringify(made.body));
  assert.equal(await prisma.community.count({ where: { name } }), 0);
  assert.equal(await prisma.communityMember.count({ where: { userId: blocked!.id } }), 0);
});

test("the team's communities stay open, requests still reach the host, and a member's own block is theirs to change", async () => {
  const [host, blocked, blocker] = await people('h4', 'b4', 'k4');
  await block(host!, blocked!.id);
  await block(blocker!, host!.id);
  const official = await community('official', null, { official: true });
  assert.equal((await ask(doors(official.slug)[0]!, blocked!)).body.status, 'ACTIVE');
  const asks = await community('asks', host!.id, { accessType: 'APPROVAL' });
  assert.equal((await ask(doors(asks.slug)[0]!, blocked!)).body.status, 'PENDING', 'the host decides on a request');
  const open = await community('own', host!.id);
  assert.equal((await ask(doors(open.slug)[0]!, blocker!)).body.status, 'ACTIVE');
});
