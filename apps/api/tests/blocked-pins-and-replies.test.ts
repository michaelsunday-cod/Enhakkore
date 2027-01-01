import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { io as connect, type Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { attachRealtime } from '../src/realtime/socket';
import { ACCOUNTS, openDeparture, prisma, startApi, type Api } from './helpers';

/**
 * A chat's history leaves out messages from people the viewer blocked, and messages the safety team holds
 * back. The pinned messages and the small preview above a reply follow the same rule.
 */
let api: Api;
let admin = '';
let server: http.Server;
let liveAt = '';
const stamp = Date.now().toString(36);
let n = 0;
type Who = { token: string; id: string };
type Shown = { id: string; body: string; replyTo?: { id: string; body: string; author: string } | null };

before(async () => {
  api = await startApi();
  admin = await api.login(ACCOUNTS.admin);
  server = http.createServer(createApp());
  attachRealtime(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  liveAt = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await api.close();
});

const block = (by: Who, who: Who) => prisma.block.create({ data: { blockerId: by.id, blockedId: who.id } });

async function group() {
  const [host, ana, ben] = [await api.register(`bpr-h${++n}`), await api.register(`bpr-a${n}`), await api.register(`bpr-b${n}`)];
  const activity = await prisma.activity.create({ data: { slug: `bpr-${stamp}-${n}`, title: `Chat ${n}`, description: 'A chat.', organiserName: 'Host', organiserUserId: host.id, status: 'PUBLISHED', chatEnabled: true, startsAt: new Date(Date.now() + 3 * 86_400_000) } });
  for (const m of [ana, ben]) await prisma.activityParticipant.create({ data: { activityId: activity.id, userId: m.id, status: 'APPROVED' } });
  const chat = await prisma.conversation.create({ data: { subjectType: 'ACTIVITY', subjectId: activity.id, title: 'chat', kind: 'GROUP' } });
  const open = async (who: Who) => {
    const r = await api.request('GET', `/experience-chats/${chat.id}`, { token: who.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const pins = async (who: Who) => (await open(who)).pinned.map((m: Shown) => m.body).sort();
  const history = async (who: Who): Promise<Shown[]> => (await api.request('GET', `/experience-chats/${chat.id}/messages`, { token: who.token })).body.items;
  const say = async (who: Who, body: string, replyToId?: string) => {
    const r = await api.request('POST', `/experience-chats/${chat.id}/messages`, { token: who.token, body: { body, ...(replyToId ? { replyToId } : {}) } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await new Promise((resolve) => setTimeout(resolve, 20));
    return r.body as Shown;
  };
  const pin = async (id: string) => assert.equal((await api.request('POST', `/experience-chats/${chat.id}/messages/${id}/pin`, { token: host.token })).status, 200);
  /** An older record: what `who` wrote since yesterday waits for the safety team. */
  const holdBack = (who: Who) => prisma.platformSetting.create({ data: { key: `ageSafety.space:ACTIVITY:${activity.id}`, value: JSON.stringify({ category: 'UNDER16', hostId: host.id, hostGoneAt: new Date(Date.now() - 86_400_000).toISOString(), gapAuthorIds: [who.id], reviewedAt: null }) } });
  for (const m of [host, ana, ben]) await open(m);
  return { host, ana, ben, chat, open, pins, history, say, pin, holdBack };
}

async function live(chatId: string, who: Who) {
  const socket: Socket = connect(liveAt, { forceNew: true, path: '/realtime', transports: ['websocket'], auth: { token: who.token }, reconnection: false });
  const heard: Shown[] = [];
  socket.on('message:new', (e: { conversationId: string; message: Shown }) => { if (e.conversationId === chatId) heard.push(e.message); });
  await new Promise<void>((resolve, reject) => { socket.once('connect', () => resolve()); socket.once('connect_error', reject); });
  const joined = await new Promise<{ ok: boolean }>((resolve) => socket.emit('conversation:join', chatId, resolve));
  assert.equal(joined.ok, true, 'on the live channel');
  return { socket, async hear(body: string) {
    for (let i = 0; i < 100; i++) { const m = heard.find((x) => x.body === body); if (m) return m; await new Promise((resolve) => setTimeout(resolve, 30)); }
    throw new Error(`"${body}" did not arrive`);
  } };
}

describe('pinned messages from someone the viewer blocked', () => {
  test('a group chat: hidden from the person who blocked, unchanged for everyone else, back after unblocking', async () => {
    const g = await group();
    await g.pin((await g.say(g.ben, 'pinned by ben')).id);
    await g.pin((await g.say(g.host, 'pinned by host')).id);
    await block(g.ana, g.ben);
    assert.deepEqual(await g.pins(g.ana), ['pinned by host']);
    assert.ok(!JSON.stringify((await g.open(g.ana)).pinned).includes(g.ben.id));
    for (const who of [g.ben, g.host, { token: admin, id: '' }]) assert.deepEqual(await g.pins(who), ['pinned by ben', 'pinned by host'], 'one person’s block changes nothing for others');
    await prisma.block.deleteMany({ where: { blockerId: g.ana.id } });
    assert.deepEqual(await g.pins(g.ana), ['pinned by ben', 'pinned by host']);
  });

  test('a trip group follows the same rule', async () => {
    const departure = await openDeparture('mikumi-adventure');
    const [ana, ben] = [await api.register(`bpr-ta${++n}`), await api.register(`bpr-tb${n}`)];
    let id = '';
    for (const p of [ana, ben]) {
      const r = await api.request('POST', '/bookings', { token: p.token, body: { tripDateId: departure.id, travellers: 1, travellerDetails: [{ fullName: 'Test Traveller' }], paymentMethod: 'MOBILE_MONEY' } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      id = r.body.booking.conversationId;
    }
    const words = `trip pin ${stamp}`;
    await prisma.message.create({ data: { conversationId: id, userId: ben.id, body: words, pinned: true } });
    const sees = async (who: Who) => (await api.request('GET', `/conversations/${id}`, { token: who.token })).body.pinned.some((m: Shown) => m.body === words);
    assert.equal(await sees(ana), true);
    await block(ana, ben);
    assert.equal(await sees(ana), false);
    assert.equal(await sees(ben), true);
  });
});
