import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { prisma, startApi, type Api } from './helpers';
import { decideParticipant } from '../src/routes/cc/operations';

/**
 * An activity anyone joins with one tap. Someone its host declined or took out asks again, and the host decides:
 * tapping Join, or leaving and withdrawing first, never lets them back in. Someone who left by themselves still
 * comes back with one tap.
 */
let api: Api;
const stamp = Date.now().toString(36);
let n = 0;
type Who = { token: string; id: string };
before(async () => { api = await startApi(); });
after(async () => { await api.close(); });

async function activity(data: { joinMode?: string; capacity?: number } = {}) {
  const [host, ana] = [await api.register(`rej-h${++n}`), await api.register(`rej-a${n}`)];
  const row = await prisma.activity.create({ data: { slug: `rej-${stamp}-${n}`, title: `Run ${n}`, description: 'A run.', organiserName: 'Host', organiserUserId: host.id, status: 'PUBLISHED', chatEnabled: true, startsAt: new Date(Date.now() + 3 * 86_400_000), ...data } });
  const post = (who: Who, path: string, body: unknown = {}) => api.request('POST', path, { token: who.token, body });
  const join = async (who: Who = ana) => { const r = await post(who, `/community/activities/${row.slug}/join`); assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
  const leave = async (who: Who = ana) => assert.equal((await post(who, `/community/activities/${row.slug}/leave`)).status, 200);
  const place = (who: Who = ana) => prisma.activityParticipant.findUniqueOrThrow({ where: { activityId_userId: { activityId: row.id, userId: who.id } } });
  const decide = async (status: string, who: Who = ana) => assert.equal((await post(host, `/community/hosting/participants/${(await place(who)).id}`, { status })).status, 200);
  const taken = async () => (await prisma.activity.findUniqueOrThrow({ where: { id: row.id } })).spotsTaken;
  const inChat = async (who: Who = ana) => !!(await prisma.conversationMember.findFirst({ where: { userId: who.id, leftAt: null, conversation: { subjectType: 'ACTIVITY', subjectId: row.id } } }));
  const asks = () => prisma.notification.count({ where: { userId: host.id, title: { startsWith: 'New request' } } });
  return { row, host, ana, join, leave, place, decide, taken, inChat, asks };
}

describe('joining again after the host said no', () => {
  test('taken out: Join sends a request, the host is told, and only the host lets them back in', async () => {
    const a = await activity();
    assert.equal((await a.join()).joined, true);
    await a.decide('DECLINED');
    assert.deepEqual([await a.taken(), await a.inChat()], [0, false]);
    const again = await a.join();
    assert.deepEqual([again.status, again.joined], ['REQUESTED', false]);
    assert.deepEqual([await a.taken(), await a.inChat(), await a.asks()], [0, false, 1]);
    await a.join();
    assert.equal((await a.place()).status, 'REQUESTED', 'tapping again changes nothing');
    await a.decide('APPROVED');
    assert.deepEqual([(await a.place()).status, await a.taken(), await a.inChat()], ['APPROVED', 1, true]);
  });

  test('leaving, or withdrawing the new request, is no way round it', async () => {
    const a = await activity();
    await a.join();
    await a.decide('DECLINED');
    await a.leave();
    assert.equal((await a.join()).joined, false, 'left after being taken out');
    await a.leave();
    assert.equal((await a.place()).status, 'DECLINED');
    assert.equal((await a.join()).joined, false, 'withdrew the second request');
    assert.equal(await a.taken(), 0);
  });

  test('moved to the waitlist by the host: they wait for the host too', async () => {
    const a = await activity();
    await a.join();
    await a.decide('WAITLIST');
    assert.equal((await a.join()).joined, false);
    await a.leave();
    assert.equal((await a.join()).joined, false);
  });

  test('a "no" that lands while they tap Join is kept', async () => {
    const a = await activity();
    await a.join();
    await a.decide('DECLINED');
    const r = await decideParticipant((await a.place()).id, 'APPROVED', { bySelf: true });
    assert.deepEqual([r.changed, r.participant.status, await a.taken()], [false, 'DECLINED', 0]);
  });
});

describe('leaving at the same moment', () => {
  test('a "no" that lands while they leave is kept', async () => {
    let both = 0;
    for (let round = 0; round < 12; round += 1) {
      const a = await activity();
      await a.join();
      const id = (await a.place()).id;
      const [no] = await Promise.all([
        api.request('POST', `/community/hosting/participants/${id}`, { token: a.host.token, body: { status: 'DECLINED' } }),
        api.request('POST', `/community/activities/${a.row.slug}/leave`, { token: a.ana.token, body: {} }),
      ]);
      if (no.status !== 200) continue; // SQLite was busy: the host is told to try again
      both += 1;
      assert.equal((await a.join()).joined, false, `round ${round}`);
      assert.equal(await a.taken(), 0);
    }
    assert.ok(both > 0);
  });

  test('a "no" already there when the leaving is saved', async () => {
    const a = await activity();
    await a.join();
    await a.decide('DECLINED');
    const r = await decideParticipant((await a.place()).id, 'CANCELLED', { bySelf: true });
    assert.deepEqual([r.changed, r.participant.status], [false, 'DECLINED']);
  });
});

describe('everyone else joins as before', () => {
  test('left by themselves: one tap and they are back', async () => {
    const a = await activity();
    await a.join();
    await a.leave();
    assert.equal((await a.place()).status, 'CANCELLED');
    assert.equal((await a.join()).joined, true);
    assert.deepEqual([await a.taken(), await a.asks()], [1, 0]);
  });

  test('let back in by the host, then left by themselves: one tap again', async () => {
    const a = await activity();
    await a.join();
    await a.decide('DECLINED');
    await a.join();
    await a.decide('APPROVED');
    await a.leave();
    assert.equal((await a.join()).joined, true);
  });

  test('left, then waited because it was full: in with one tap once there is room', async () => {
    const a = await activity({ capacity: 1 });
    await a.join();
    await a.leave();
    const ben = await api.register(`rej-b${n}`);
    await a.join(ben);
    assert.equal((await a.join()).status, 'WAITLIST');
    await a.leave(ben);
    assert.equal((await a.join()).joined, true);
  });

  test('where the host approves each person, withdrawing a first request stays a withdrawal', async () => {
    const a = await activity({ joinMode: 'APPROVAL' });
    assert.equal((await a.join()).status, 'REQUESTED');
    await a.leave();
    assert.equal((await a.place()).status, 'CANCELLED');
    await a.join();
    await a.leave();
    assert.equal((await a.place()).status, 'CANCELLED');
  });
});
