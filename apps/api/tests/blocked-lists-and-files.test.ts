import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { openDeparture, prisma, startApi, type Api } from './helpers';

/**
 * A shared chat leaves out what someone the viewer blocked wrote. A trip's shared files, announcements and
 * the chat lists (last message, unread count) follow the same rule, for that viewer only.
 */
let api: Api;
const stamp = Date.now().toString(36);
let n = 0;
type Who = { token: string; id: string };

before(async () => { api = await startApi(); });
after(async () => { await api.close(); });

const block = (by: Who, who: Who) => prisma.block.create({ data: { blockerId: by.id, blockedId: who.id } });
const unblock = (by: Who) => prisma.block.deleteMany({ where: { blockerId: by.id } });
const get = async (path: string, who?: Who) => {
  const r = await api.request('GET', path, who ? { token: who.token } : {});
  assert.equal(r.status, 200, `${path} ${JSON.stringify(r.body)}`);
  return r.body;
};
const people = async (tag: string) => { n += 1; return [await api.register(`blf-${tag}a${n}`), await api.register(`blf-${tag}b${n}`), await api.register(`blf-${tag}c${n}`)] as Who[]; };

async function trip() {
  const departure = await openDeparture('mikumi-adventure');
  const [ana, ben, cy] = await people('t');
  let id = '';
  for (const p of [ana, ben, cy]) {
    const r = await api.request('POST', '/bookings', { token: p.token, body: { tripDateId: departure.id, travellers: 1, travellerDetails: [{ fullName: 'Test Traveller' }], paymentMethod: 'MOBILE_MONEY' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    id = r.body.booking.conversationId;
  }
  return { ana, ben, cy, id };
}

async function community(kind: 'COMMUNITY' | 'STUDY_GROUP') {
  const [ana, ben, cy] = await people('g');
  const row = await prisma.community.create({ data: { slug: `blf-${stamp}-${n}`, name: `Group ${stamp} ${n}`, kind, status: 'PUBLISHED', chatEnabled: true, members: { create: [{ userId: ana.id, role: 'MEMBER', status: 'ACTIVE' }, { userId: ben.id, role: 'ADMIN', status: 'ACTIVE' }, { userId: cy.id, role: 'ADMIN', status: 'ACTIVE' }] } } });
  const chat = await prisma.conversation.create({ data: { subjectType: 'COMMUNITY', subjectId: row.id, title: row.name, kind: 'GROUP' } });
  return { ana, ben, cy, row, chat };
}

const HOUR = 3_600_000;
/** cy wrote an hour before ben; neither is read. */
async function twoMessages(conversationId: string, ben: Who, cy: Who) {
  const now = Date.now();
  await prisma.message.create({ data: { conversationId, userId: cy.id, body: `from cy ${stamp}`, createdAt: new Date(now + HOUR) } });
  await prisma.message.create({ data: { conversationId, userId: ben.id, body: `from ben ${stamp}`, createdAt: new Date(now + 2 * HOUR) } });
}

describe('a trip’s shared files', () => {
  test('nothing shared by someone the viewer blocked; unchanged for others; back after unblocking', async () => {
    const { ana, ben, cy, id } = await trip();
    for (const [who, name] of [[ben, 'ben'], [cy, 'cy']] as const) for (const kind of ['DOCUMENT', 'IMAGE']) {
      await prisma.message.create({ data: { conversationId: id, userId: who.id, kind, body: `${name} ${kind} ${stamp}${n}`, attachments: JSON.stringify([`https://files.test/${name}-${kind}`]) } });
    }
    const files = async (who: Who) => (await get(`/conversations/${id}`, who)).documents.map((m: { body: string }) => m.body).filter((b: string) => b.endsWith(`${stamp}${n}`)).map((b: string) => b.split(' ').slice(0, 2).join(' ')).sort();
    const all = ['ben DOCUMENT', 'ben IMAGE', 'cy DOCUMENT', 'cy IMAGE'];
    assert.deepEqual(await files(ana), all);
    await block(ana, ben);
    assert.deepEqual(await files(ana), ['cy DOCUMENT', 'cy IMAGE']);
    assert.ok(!JSON.stringify((await get(`/conversations/${id}`, ana)).documents).includes('files.test/ben'));
    for (const who of [ben, cy]) assert.deepEqual(await files(who), all);
    await unblock(ana);
    assert.deepEqual(await files(ana), all);
  });
});
