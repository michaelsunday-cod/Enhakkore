import assert from 'node:assert/strict';
import { format } from 'node:util';
import { after, before, describe, test } from 'node:test';
import { wellFormedText } from '@enhakkore/shared';
import { decryptText } from '../src/lib/crypto';
import { pushTestOutbox } from '../src/services/push';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';

/**
 * 1. The words of a private message are encrypted in the messages table, so they are never saved readable in
 *    its notification. The phone alert still shows them.
 * 2. Someone who left a group chat, or was removed, sees only the pinned messages their history allows.
 */
let api: Api;
let admin = '';
let site = '';
const stamp = Date.now().toString(36);
let n = 0;
type Who = { token: string; id: string };

before(async () => {
  api = await startApi();
  admin = await api.login(ACCOUNTS.admin);
  site = api.base.replace(/\/api$/, '');
});
after(async () => api.close());

const pause = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => Promise<T | null | undefined> | T | null | undefined): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await pause(50);
  }
  throw new Error('nothing arrived in time');
}

describe('the notification of a private message', () => {
  async function pair(requestStatus = 'ACCEPTED') {
    const a = await api.register(`pmf-a${++n}`);
    const b = await api.register(`pmf-b${n}`);
    const chat = await prisma.conversation.create({
      data: { title: 'Direct', kind: 'DIRECT', directKey: [a.id, b.id].sort().join(':'), requestStatus, requestedById: a.id, members: { create: [{ userId: a.id }, { userId: b.id }] } },
    });
    const send = (body: Record<string, unknown>) => api.request('POST', `/messages/${chat.id}/messages`, { token: a.token, body });
    const saved = () => eventually(() => prisma.notification.findFirst({ where: { userId: b.id, type: { in: ['DIRECT_MESSAGE', 'MESSAGE_REQUEST'] } } }));
    const alert = () => eventually(() => pushTestOutbox.find((p) => p.userId === b.id && p.link?.startsWith('/account/messages')));
    return { a, b, chat, send, saved, alert };
  }

  test('a text: nothing saved or listed holds its words, and the phone alert still shows them', async (t) => {
    const secret = `zzsecret${stamp} meet me at the blue door`;
    const { a, b, chat, send, saved, alert } = await pair();
    const printed: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error'] as const) t.mock.method(console, level, (...args: unknown[]) => void printed.push(format(...args)));
    const sent = await send({ body: secret });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const row = await saved();
    assert.equal(row.body, 'Sent a message');
    assert.ok(!JSON.stringify(row).includes('zzsecret'));
    const stored = await prisma.message.findUniqueOrThrow({ where: { id: sent.body.id } });
    assert.ok(!stored.body.includes('zzsecret'), 'the message itself is encrypted');
    assert.equal(decryptText(stored.body), secret);
    const list = await api.request('GET', '/me/notifications', { token: b.token });
    assert.equal(list.status, 200);
    assert.ok(JSON.stringify(list.body).includes('Sent a message'));
    assert.ok(!JSON.stringify(list.body).includes('zzsecret'), 'the notification list does not show the words');
    const push = await alert();
    assert.equal(push.body, secret, 'the phone alert is as before');
    assert.equal(push.link, `/account/messages/${chat.id}`);
    assert.ok(!JSON.stringify(push.data ?? {}).includes('zzsecret'), 'the alert’s data fields carry no words');
    const recorded = await Promise.all([prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }), prisma.memberActivity.findMany({ where: { userId: { in: [a.id, b.id] } } }), prisma.notificationDelivery.findMany()]);
    assert.ok(!JSON.stringify(recorded).includes('zzsecret'), 'the audit log, member activity and delivery records hold no words');
    assert.ok(!printed.join('\n').includes('zzsecret'), 'nor does the server log');
  });

  test('a long text is shortened on the alert as before, without half an emoji', async () => {
    const { send, saved, alert } = await pair();
    assert.equal((await send({ body: `${'a'.repeat(118)}😀😀😀 zztail` })).status, 201);
    assert.equal((await saved()).body, 'Sent a message');
    const push = await alert();
    assert.ok(push.body.startsWith('a'.repeat(100)) && push.body.length <= 123 && !push.body.includes('zztail'));
    assert.equal(push.body, wellFormedText(push.body));
  });

  test('a photo with words, and a message request, keep their wording', async () => {
    const photo = await pair();
    assert.equal((await photo.send({ kind: 'IMAGE', body: `zzcaption${stamp}`, attachments: [`${site}/uploads/pmf-${stamp}.jpg`] })).status, 201);
    assert.equal((await photo.saved()).body, 'Sent image');
    assert.equal((await photo.alert()).body, 'Sent image');
    const request = await pair('PENDING');
    assert.equal((await request.send({ body: `zzrequest${stamp}` })).status, 201);
    const row = await request.saved();
    assert.equal(row.type, 'MESSAGE_REQUEST');
    assert.match(row.body, /would like to message you\.$/);
    assert.equal((await request.alert()).body, row.body, 'a request’s alert does not show the words either, as before');
  });
});

describe('pinned messages of a group chat follow the history limit', () => {
  async function group() {
    const host = await api.register(`pin-host${++n}`);
    const stays = await api.register(`pin-stays${n}`);
    const goes = await api.register(`pin-goes${n}`);
    const activity = await prisma.activity.create({ data: { slug: `pin-${stamp}-${n}`, title: `Pin test ${n}`, description: 'Pinned messages.', organiserName: 'Host', organiserUserId: host.id, status: 'PUBLISHED', chatEnabled: true, startsAt: new Date(Date.now() + 3 * 86_400_000) } });
    for (const m of [stays, goes]) await prisma.activityParticipant.create({ data: { activityId: activity.id, userId: m.id, status: 'APPROVED' } });
    const chat = await prisma.conversation.create({ data: { subjectType: 'ACTIVITY', subjectId: activity.id, title: 'pins', kind: 'GROUP' } });
    const open = async (who: Who) => {
      const r = await api.request('GET', `/experience-chats/${chat.id}`, { token: who.token });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body;
    };
    const pins = async (who: Who) => (await open(who)).pinned.map((m: { body: string }) => m.body).sort();
    const history = async (who: Who) => (await api.request('GET', `/experience-chats/${chat.id}/messages`, { token: who.token })).body.items.map((m: { body: string }) => m.body);
    const say = async (who: Who, body: string, extra: Record<string, unknown> = {}) => {
      const r = await api.request('POST', `/experience-chats/${chat.id}/messages`, { token: who.token, body: { body, ...extra } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      await pause();
      return r.body.id as string;
    };
    const pin = async (id: string) => assert.equal((await api.request('POST', `/experience-chats/${chat.id}/messages/${id}/pin`, { token: host.token })).status, 200);
    const remove = async (restore = false) => assert.equal((await api.request('POST', `/experience-chats/${chat.id}/members/${goes.id}/remove`, { token: host.token, body: { restore } })).status, 200);
    for (const m of [host, stays, goes]) await open(m);
    return { host, stays, goes, activity, chat, open, pins, history, say, pin, remove };
  }

  test('removed: what was said before stays, even if pinned later; anything newer does not show, nor as a reply preview', async () => {
    const g = await group();
    await g.pin(await g.say(g.host, 'old pinned'));
    const late = await g.say(g.host, 'old, pinned later');
    await g.remove();
    await pause();
    await g.pin(late);
    const fresh = await g.say(g.host, 'new pinned');
    await g.pin(fresh);
    await g.pin(await g.say(g.stays, 'new reply pinned', { replyToId: fresh }));
    const view = await g.open(g.goes);
    assert.ok(view.historyUntil);
    assert.deepEqual(view.pinned.map((m: { body: string }) => m.body).sort(), ['old pinned', 'old, pinned later']);
    assert.ok(!JSON.stringify(view).includes('new '), 'nothing newer anywhere in the answer');
    const history = await g.history(g.goes);
    for (const body of view.pinned.map((m: { body: string }) => m.body)) assert.ok(history.includes(body), `the history shows "${body}" too`);
    const all = ['new pinned', 'new reply pinned', 'old pinned', 'old, pinned later'];
    assert.deepEqual(await g.pins(g.stays), all, 'a member sees every pinned message');
    assert.deepEqual(await g.pins(g.host), all, 'so does the organiser');
    assert.deepEqual(await g.pins({ token: admin, id: '' }), all, 'so does the team');
  });

  test('let back in: every pinned message again', async () => {
    const g = await group();
    await g.pin(await g.say(g.host, 'before'));
    await g.remove();
    await pause();
    await g.pin(await g.say(g.host, 'while away'));
    assert.deepEqual(await g.pins(g.goes), ['before']);
    await g.remove(true);
    assert.deepEqual(await g.pins(g.goes), ['before', 'while away']);
  });

  test('left the activity, then joined again', async () => {
    const g = await group();
    await g.pin(await g.say(g.host, 'before'));
    await prisma.activityParticipant.updateMany({ where: { activityId: g.activity.id, userId: g.goes.id }, data: { status: 'CANCELLED' } });
    assert.deepEqual(await g.pins(g.goes), ['before'], 'this visit records when they left');
    await pause();
    await g.pin(await g.say(g.host, 'after they left'));
    assert.deepEqual(await g.pins(g.goes), ['before']);
    await prisma.activityParticipant.updateMany({ where: { activityId: g.activity.id, userId: g.goes.id }, data: { status: 'APPROVED' } });
    assert.deepEqual(await g.pins(g.goes), ['after they left', 'before']);
  });

  test('a deleted or unpinned message shows to nobody', async () => {
    const g = await group();
    const gone = await g.say(g.host, 'deleted');
    const loose = await g.say(g.host, 'unpinned');
    await g.pin(gone);
    await g.pin(loose);
    await g.remove();
    assert.equal((await api.request('DELETE', `/experience-chats/${g.chat.id}/messages/${gone}`, { token: g.host.token })).status, 200);
    await g.pin(loose);
    for (const who of [g.host, g.stays, g.goes]) assert.deepEqual(await g.pins(who), []);
  });

  test('a message the safety team holds back from the history is held back from the pins too', async () => {
    const g = await group();
    await g.pin(await g.say(g.stays, 'held back'));
    await g.pin(await g.say(g.host, 'ordinary'));
    await prisma.platformSetting.create({ data: { key: `ageSafety.space:ACTIVITY:${g.activity.id}`, value: JSON.stringify({ category: 'UNDER16', hostId: g.host.id, hostGoneAt: new Date(Date.now() - 86_400_000).toISOString(), gapAuthorIds: [g.stays.id], reviewedAt: null }) } });
    assert.ok(!(await g.history(g.goes)).includes('held back'));
    assert.deepEqual(await g.pins(g.goes), ['ordinary']);
    assert.deepEqual(await g.pins({ token: admin, id: '' }), ['held back', 'ordinary']);
  });
});
