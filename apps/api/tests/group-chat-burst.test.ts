/**
 * Many messages at nearly the same moment in a big group. Each message used to look up who already had an
 * unread notice before the others had saved theirs, so everyone got one notice per message; and every notice
 * started its own device look-ups for every member at once, with no limit.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createApp } from '../src/app';
import { env } from '../src/env';
import { attachRealtime } from '../src/realtime/socket';
import { openDeparture, prisma, startApi, type Api } from './helpers';

const MEMBERS = 120;
const SENDERS = 6;
const EACH = 4;
let api: Api;
before(async () => { api = await startApi(); });
after(async () => api.close());

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function settled(read: () => Promise<number>) {
  let last = -1;
  for (let same = 0, i = 0; i < 100 && same < 5; i++) {
    await pause(200);
    const now = await read();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return last;
}

async function bigGroup(tag: string) {
  const owner = await api.register(`${tag}-owner`);
  const senders = [];
  for (let i = 0; i < SENDERS; i++) senders.push(await api.register(`${tag}-s${i}`));
  const community = await prisma.community.create({ data: { slug: `${tag}-${Date.now()}`, name: 'Burst group', description: 'Test', status: 'PUBLISHED', chatEnabled: true, createdById: owner.id } });
  await prisma.user.createMany({ data: Array.from({ length: MEMBERS }, (_, i) => ({ email: `${tag}-${Date.now()}-${i}@example.test`, name: `Member ${i}`, passwordHash: 'x' })) });
  const quiet = await prisma.user.findMany({ where: { email: { startsWith: `${tag}-` }, passwordHash: 'x' }, select: { id: true } });
  const everyone = [owner.id, ...senders.map((s) => s.id), ...quiet.map((q) => q.id)];
  await prisma.communityMember.createMany({ data: everyone.map((userId) => ({ communityId: community.id, userId, status: 'ACTIVE' })) });
  const chat = await prisma.conversation.create({ data: { kind: 'GROUP', title: 'Burst group', subjectType: 'COMMUNITY', subjectId: community.id, members: { create: everyone.map((userId) => ({ userId })) } } });
  return { chat, senders, quiet: quiet.map((q) => q.id), link: `/account/chats/${chat.id}` };
}

describe('a burst of messages in a big group', () => {
  test('every message is kept once, and each person gets one unread notice', async () => {
    const { chat, senders, quiet, link } = await bigGroup('burst');
    const posts = senders.flatMap((sender, s) => Array.from({ length: EACH }, (_, i) => ({ sender, clientId: `burst_${s}_${i}_abcdef`, body: `Message ${s}-${i}` })));
    // A phone that hears nothing back sends the same message again: both copies arrive together.
    const sent = await Promise.all([...posts, ...posts.slice(0, 4)].map((p) => api.request('POST', `/experience-chats/${chat.id}/messages`, { token: p.sender.token, body: { body: p.body, clientId: p.clientId } })));
    for (const r of sent) assert.ok(r.status === 201 || r.status === 200, `sent: ${r.status} ${JSON.stringify(r.body)}`);
    assert.equal(await prisma.message.count({ where: { conversationId: chat.id } }), posts.length, 'every message is stored, none twice');
    await settled(() => prisma.notification.count({ where: { link, type: 'CHAT_MESSAGE' } }));
    const notices = await prisma.notification.groupBy({ by: ['userId'], where: { link, type: 'CHAT_MESSAGE', userId: { in: quiet } }, _count: { _all: true } });
    assert.equal(notices.length, quiet.length, 'everyone is told');
    assert.equal(Math.max(...notices.map((n) => n._count._all)), 1, 'once each');

    // Read, then a new message: told again.
    await prisma.notification.updateMany({ where: { link }, data: { read: true } });
    assert.equal((await api.request('POST', `/experience-chats/${chat.id}/messages`, { token: senders[0]!.token, body: { body: 'Later' } })).status, 201);
    await settled(() => prisma.notification.count({ where: { link, type: 'CHAT_MESSAGE', read: false } }));
    assert.equal(await prisma.notification.count({ where: { link, type: 'CHAT_MESSAGE', read: false, userId: { in: quiet } } }), quiet.length, 'the next message after reading is announced');
  });

  test('a trip group: messages sent together are kept once, and each traveller gets one unread notice', async () => {
    const departure = await openDeparture('mikumi-adventure', 4);
    const people = [await api.register('burst-t1'), await api.register('burst-t2')];
    let id = '';
    for (const p of people) {
      const r = await api.request('POST', '/bookings', { token: p.token, body: { tripDateId: departure.id, travellers: 1, travellerDetails: [{ fullName: 'Test Traveller' }], paymentMethod: 'MOBILE_MONEY' } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      id = r.body.booking.conversationId;
    }
    await prisma.user.createMany({ data: Array.from({ length: MEMBERS }, (_, i) => ({ email: `tripburst-${i}@example.test`, name: `Traveller ${i}`, passwordHash: 'x' })) });
    const quiet = (await prisma.user.findMany({ where: { email: { startsWith: 'tripburst-' } }, select: { id: true } })).map((u) => u.id);
    await prisma.conversationMember.createMany({ data: quiet.map((userId) => ({ conversationId: id, userId })) });
    const posts = people.flatMap((sender, s) => Array.from({ length: 6 }, (_, i) => ({ sender, clientId: `trip_${s}_${i}_abcdefg`, body: `Trip ${s}-${i}` })));
    const sent = await Promise.all([...posts, ...posts.slice(0, 3)].map((p) => api.request('POST', `/conversations/${id}/messages`, { token: p.sender.token, body: { body: p.body, clientId: p.clientId } })));
    for (const r of sent) assert.ok(r.status === 201 || r.status === 200, `sent: ${r.status} ${JSON.stringify(r.body)}`);
    assert.equal(await prisma.message.count({ where: { conversationId: id, clientId: { startsWith: 'trip_' } } }), posts.length);
    const where = { link: `/account/groups/${id}`, type: 'CHAT_MESSAGE', userId: { in: quiet } };
    await settled(() => prisma.notification.count({ where }));
    const notices = await prisma.notification.groupBy({ by: ['userId'], where, _count: { _all: true } });
    assert.equal(notices.length, quiet.length, 'everyone is told');
    assert.equal(Math.max(...notices.map((n) => n._count._all)), 1, 'once each');
  });

  test('a notice to many people looks up their devices a few at a time', async () => {
    const { notifyMany } = await import('../src/services/notifications');
    const people = Array.from({ length: MEMBERS }, (_, i) => ({ email: `reach-${Date.now()}-${i}@example.test`, name: `Reach ${i}`, passwordHash: 'x' }));
    await prisma.user.createMany({ data: people });
    const ids = (await prisma.user.findMany({ where: { email: { in: people.map((p) => p.email) } }, select: { id: true } })).map((u) => u.id);
    // One person has a browser that no longer exists at an address that is never contacted.
    await prisma.pushSubscription.create({ data: { userId: ids[7]!, endpoint: 'http://127.0.0.1/never', p256dh: 'x', auth: 'x' } });
    const original = prisma.pushSubscription.findMany;
    const settings = env as { nodeEnv: string };
    const mode = settings.nodeEnv;
    let open = 0, peak = 0, calls = 0;
    (prisma.pushSubscription as any).findMany = async (args: unknown) => {
      calls += 1; open += 1; peak = Math.max(peak, open);
      try { await pause(5); return await (original as any).call(prisma.pushSubscription, args); } finally { open -= 1; }
    };
    settings.nodeEnv = 'development'; // the real sender, not the test outbox
    try {
      await notifyMany(ids, { type: 'SYSTEM_ALERT', title: 'Reach', body: 'Reach' });
      await settled(async () => calls);
    } finally {
      settings.nodeEnv = mode;
      (prisma.pushSubscription as any).findMany = original;
    }
    assert.ok(calls > 0, 'devices were looked up');
    assert.ok(calls <= 20, `${calls} look-ups for ${ids.length} people`);
    assert.ok(peak <= 20, `${peak} at the same time`);
    assert.equal(await prisma.pushSubscription.count({ where: { userId: ids[7]! } }), 0, 'the person with a device was still reached');
  });

  test('on screen: each message is shown once, the chat list is told a few times, and a dropped phone catches up', async () => {
    const { chat, senders } = await bigGroup('live');
    const reader = senders[0]!;
    const server = http.createServer(createApp());
    attachRealtime(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const open = async () => {
      const shown: string[] = [];
      const lists: { conversationId: string }[] = [];
      const socket = connect(at, { forceNew: true, path: '/realtime', transports: ['websocket'], auth: { token: reader.token }, reconnection: false });
      socket.on('message:new', (e: { message: { id: string } }) => shown.push(e.message.id));
      socket.on('inbox:changed', (e) => lists.push(e));
      await new Promise<void>((resolve, reject) => { socket.once('connect', () => resolve()); socket.once('connect_error', reject); });
      const joined = await new Promise<{ ok: boolean }>((resolve) => socket.emit('conversation:join', chat.id, resolve));
      assert.equal(joined.ok, true);
      return { socket, shown, lists };
    };
    const post = async (s: number, i: number) => {
      const r = await fetch(`${at}/api/experience-chats/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${senders[s]!.token}` }, body: JSON.stringify({ body: `Live ${s}-${i}`, clientId: `live_${s}_${i}_abcdefg` }) });
      assert.ok(r.status === 201 || r.status === 200, `sent: ${r.status}`);
      return ((await r.json()) as { id: string }).id;
    };
    const first = await open();
    try {
      const jobs: Promise<string>[] = [];
      for (let s = 1; s < SENDERS; s++) for (let i = 0; i < 3; i++) jobs.push(post(s, i), post(s, i)); // each sent twice at once
      const ids = new Set(await Promise.all(jobs));
      assert.equal(ids.size, (SENDERS - 1) * 3);
      await settled(async () => first.shown.length + first.lists.length);
      await pause(700);
      assert.deepEqual([...first.shown].sort(), [...ids].sort(), 'every message shown, none twice');
      assert.ok(first.lists.length >= 1 && first.lists.length <= 6, `chat list told ${first.lists.length} times for ${ids.size} messages`);

      // The phone drops, two messages are sent, and it connects again.
      first.socket.disconnect();
      const missed = [await post(1, 10), await post(2, 10)];
      const again = await open();
      try {
        const history = await fetch(`${at}/api/experience-chats/${chat.id}/messages`, { headers: { authorization: `Bearer ${reader.token}` } });
        const items = ((await history.json()) as { items: { id: string }[] }).items.map((m) => m.id);
        for (const id of missed) assert.equal(items.filter((x) => x === id).length, 1, 'the missed message is there once');
        const next = await post(3, 10);
        await settled(async () => again.shown.length);
        assert.deepEqual(again.shown, [next], 'after coming back, only the new message arrives live');
      } finally { again.socket.disconnect(); }
    } finally {
      first.socket.disconnect();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('a private alert does not wait behind a big group, and a failed one stops nobody', async () => {
    const { pushGroup, pushOne } = await import('../src/services/pushQueue');
    let together = 0, most = 0;
    const done: string[] = [];
    const job = (name: string, ms: number, fail = false) => async () => {
      together += 1; most = Math.max(most, together);
      await pause(ms);
      together -= 1; done.push(name);
      if (fail) throw new Error('test: push service said no');
    };
    const quiet = console.error;
    console.error = () => undefined;
    try {
      pushGroup(Array.from({ length: 100 }, (_, i) => i), 30, async (some) => some.map((i) => job(`g${i}`, 20, i === 3)));
      pushGroup([1, 2], 30, async (some) => some.map((i) => job(`small${i}`, 20)));
      await pause(30);
      pushOne(job('private', 1));
      await settled(async () => done.length);
    } finally { console.error = quiet; }
    assert.equal(done.length, 103, 'everybody was tried, once');
    assert.equal(new Set(done).size, 103);
    assert.ok(most <= 10, `${most} together`);
    assert.ok(done.indexOf('private') < 40, `private alert was number ${done.indexOf('private')}`);
    assert.ok(done.indexOf('small2') < 40, `the small group finished at ${done.indexOf('small2')}`);
  });
});
