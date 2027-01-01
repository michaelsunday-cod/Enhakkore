import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ACCOUNTS, prisma } from './helpers';
import { pushTestOutbox } from '../src/services/push';
import { eventually, harness, settle, type Harness, type Member } from './p1-child-helpers';

/**
 * Who is named in group chats (routes/groupChats.ts). Groups and communities are open to every age together
 * (docs/nearby/AGE_SAFETY_POLICY.md, rule 4), so everyone in a chat sees who is speaking: in messages, live
 * copies, shared resources, reply previews and notices.
 *  - No response, live copy or notice carries anyone's age or date of birth.
 *  - System notices (removal by a moderator) name nobody; the detail stays in the audit log. A message the
 *    safety filter holds leaves no trace in the chat until it is approved.
 */
let h: Harness;
let admin = '';
let adminId = '';
let adult: Member;
let adultB: Member;
let kid: Member;
let kid2: Member;
let chatId = '';
let organiser: Member;
let activityId = '';
let activityChat = '';
let activityKid: Member;
let activityKid2: Member;
let activityAdult: Member;

/** Words that would give away somebody's age in anything sent to a member. */
const NO_AGE = /dateOfBirth|ageGroup|ageCategory|ageCategoryChangedAt|isMinor|under-?1[68]/i;

const link = () => `/account/chats/${chatId}`;

async function post(token: string, id: string, body: Record<string, unknown>) {
  return h.api.request('POST', `/experience-chats/${id}/messages`, { token, body });
}

before(async () => {
  h = await harness('il');
  admin = await h.api.login(ACCOUNTS.admin);
  adminId = (await prisma.user.findUniqueOrThrow({ where: { email: ACCOUNTS.admin } })).id;
  adult = await h.member('iladult', 30);
  adultB = await h.member('iladultb', 40);
  kid = await h.member('ilkid', 14);
  kid2 = await h.member('ilkidb', 13);
  // An official community with members of every age, and the team.
  const community = await prisma.community.create({ data: { slug: `p1-il-${Date.now().toString(36)}`, name: 'P1 Mixed Community', status: 'PUBLISHED', official: true, chatEnabled: true } });
  for (const m of [adult, adultB, kid, kid2]) await prisma.communityMember.create({ data: { communityId: community.id, userId: m.id, status: 'ACTIVE' } });
  for (const token of [adult.token, adultB.token, kid.token, kid2.token, admin]) {
    const opened = await h.api.request('POST', '/experience-chats/open', { token, body: { subjectType: 'COMMUNITY', subjectId: community.id } });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    chatId = opened.body.id;
  }
  // A team-made activity run by an adult organiser, for moderation notices.
  organiser = await h.member('ilorg', 35);
  activityKid = await h.member('ilactkid', 14);
  activityKid2 = await h.member('ilactkidb', 15);
  activityAdult = await h.member('ilactadult', 28);
  const activity = await prisma.activity.create({ data: { slug: `p1-il-act-${Date.now().toString(36)}`, title: 'P1 Football', description: 'Kick-about', organiserName: 'Organiser', organiserUserId: organiser.id, source: 'ADMIN', status: 'PUBLISHED', chatEnabled: true, startsAt: new Date(Date.now() + 5 * 86_400_000) } });
  activityId = activity.id;
  for (const m of [activityKid, activityKid2, activityAdult]) await prisma.activityParticipant.create({ data: { activityId, userId: m.id, status: 'APPROVED' } });
  for (const token of [organiser.token, activityKid.token, activityKid2.token, activityAdult.token]) {
    const opened = await h.api.request('POST', '/experience-chats/open', { token, body: { subjectType: 'ACTIVITY', subjectId: activityId } });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    activityChat = opened.body.id;
  }
});
after(async () => h.close());

describe('A2-2 notifications', () => {
  test('the new-message notice names the author to every member, row and push, and never an age', async () => {
    await prisma.notification.deleteMany({ where: { link: link() } });
    pushTestOutbox.length = 0;
    const posted = await post(kid.token, chatId, { body: 'hello everyone' });
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    const everyone = [adult.id, adultB.id, kid2.id, adminId];
    const rows = await eventually(async () => {
      const found = await prisma.notification.findMany({ where: { link: link(), type: 'CHAT_MESSAGE' } });
      return everyone.every((id) => found.some((n) => n.userId === id)) ? found : null;
    });
    assert.ok(rows, 'every member was notified');
    for (const id of everyone) assert.equal(rows!.find((n) => n.userId === id)!.body, `@${kid.username}: hello everyone`);
    const pushes = await eventually(() => ([adult.id, kid2.id].every((id) => pushTestOutbox.some((p) => p.userId === id && p.link === link())) ? pushTestOutbox : null));
    assert.ok(pushes, 'pushes sent');
    for (const id of [adult.id, kid2.id]) assert.ok(String(pushes!.find((p) => p.userId === id && p.link === link())!.icon).includes(kid.username), 'with the picture');
    assert.doesNotMatch(JSON.stringify([rows, pushes]), NO_AGE);
  });

  test('reply and mention alerts reach the person by name across ages; someone who blocked the author hears nothing', async () => {
    const kidMessage = await post(kid.token, chatId, { body: 'who is coming saturday' });
    assert.equal(kidMessage.status, 201);
    await prisma.notification.deleteMany({ where: { link: link() } });
    const reply = await post(adult.token, chatId, { body: 'me', replyToId: kidMessage.body.id });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    assert.ok(await eventually(() => prisma.notification.findFirst({ where: { userId: kid.id, link: link(), title: { startsWith: `@${adult.username} replied to you` } } })));
    const mention = await post(kid2.token, chatId, { body: `@${adultB.username} are you in?` });
    assert.equal(mention.status, 201);
    assert.ok(await eventually(() => prisma.notification.findFirst({ where: { userId: adultB.id, link: link(), title: { startsWith: `@${kid2.username} mentioned you` } } })));
    // Rule 5: either person can block the other.
    assert.ok((await h.api.request('POST', '/community/blocks', { token: kid2.token, body: { userId: adultB.id } })).status < 300);
    await prisma.notification.deleteMany({ where: { link: link(), userId: { in: [kid.id, kid2.id] } } });
    await post(adultB.token, chatId, { body: `@${kid2.username} @${kid.username} hello` });
    assert.ok(await eventually(() => prisma.notification.findFirst({ where: { userId: kid.id, link: link() } })), 'others are told');
    await settle(200);
    assert.equal(await prisma.notification.count({ where: { userId: kid2.id, link: link() } }), 0, 'the one who blocked is not');
    await prisma.block.deleteMany({ where: { blockerId: kid2.id } });
  });
});

describe('A2-2 resources and reply previews', () => {
  test('shared resources name who shared them to every member, with no age', async () => {
    await prisma.message.create({ data: { conversationId: chatId, userId: kid.id, kind: 'DOCUMENT', body: 'my homework', attachments: '[]' } });
    for (const token of [adult.token, kid2.token, admin]) {
      const r = await h.api.request('GET', `/experience-chats/${chatId}/resources`, { token });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.items.find((x: { body: string }) => x.body === 'my homework').author.id, kid.id);
      assert.doesNotMatch(JSON.stringify(r.body), NO_AGE);
    }
  });

  test('reply previews name both people, in the response, live and over REST', async () => {
    const adultSocket = await h.open(adultB.token);
    const kidSocket = await h.open(kid2.token);
    for (const s of [adultSocket, kidSocket]) assert.deepEqual(await h.join(s.s, chatId), { ok: true });
    const kidMessage = await post(kid.token, chatId, { body: 'anyone for chess' });
    const reply = await post(adult.token, chatId, { body: 'sure', replyToId: kidMessage.body.id });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    assert.equal(reply.body.replyTo.author, `@${kid.username}`);
    for (const s of [adultSocket, kidSocket]) {
      const copy = await eventually(() => s.events.find((e) => e.name === 'message:new' && e.payload.message.id === reply.body.id));
      assert.equal(copy!.payload.message.author.id, adult.id);
      assert.equal(copy!.payload.message.replyTo.author, `@${kid.username}`);
      assert.doesNotMatch(JSON.stringify(copy!.payload), NO_AGE);
    }
    const list = await h.api.request('GET', `/experience-chats/${chatId}/messages`, { token: adultB.token });
    assert.equal(list.body.items.find((m: { id: string }) => m.id === reply.body.id).replyTo.author, `@${kid.username}`);
    assert.doesNotMatch(JSON.stringify(list.body), NO_AGE);
  });
});

describe('A2-2 system notices', () => {
  test('a held message leaves no trace in the chat (no notice, REST or live); the held entry and the catch keep who it was; approved, it reaches the chat like any other message', async () => {
    const adultSocket = await h.open(adultB.token);
    assert.deepEqual(await h.join(adultSocket.s, chatId), { ok: true });
    const before = await prisma.message.count({ where: { conversationId: chatId } });
    const caught = await post(kid.token, chatId, { body: 'send nudes please' });
    assert.equal(caught.status, 422);
    assert.equal(caught.body.error.code, 'held_for_review');
    assert.equal(await prisma.message.count({ where: { conversationId: chatId } }), before, 'nothing written to the chat, not even a notice');
    const hold = await prisma.moderationHold.findFirstOrThrow({ where: { surface: 'CHAT_MESSAGE', contextId: chatId, authorId: kid.id }, orderBy: { createdAt: 'desc' } });
    assert.equal(hold.status, 'PENDING');
    assert.equal(await prisma.moderationStrike.count({ where: { userId: kid.id, conversationId: chatId } }), 1, 'the catch keeps the sender');
    await settle(300);
    assert.ok(!adultSocket.events.some((e) => e.name === 'message:new' && JSON.stringify(e.payload).includes('send nudes')), 'nothing live');
    // A moderator approves it (a false positive): delivered as if just sent, with its author.
    const approved = await h.api.request('POST', `/cc/content-moderation/holds/${hold.id}/approve`, { token: admin, body: {} });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const stored = await prisma.message.findUniqueOrThrow({ where: { id: approved.body.publishedId } });
    assert.equal(stored.userId, kid.id);
    const live = await eventually(() => adultSocket.events.find((e) => e.name === 'message:new' && e.payload.message.id === stored.id));
    assert.ok(live, 'the approved message is delivered live');
    assert.equal(live!.payload.message.author.id, kid.id);
    const list = await h.api.request('GET', `/experience-chats/${chatId}/messages`, { token: adult.token });
    const seen = list.body.items.find((m: { id: string }) => m.id === stored.id);
    assert.equal(seen.author.id, kid.id);
  });

  test('removal by the organiser: the chat notice names nobody, the audit log keeps the detail, the organiser still sees every name', async () => {
    const adultSocket = await h.open(activityAdult.token);
    assert.deepEqual(await h.join(adultSocket.s, activityChat), { ok: true });
    const removed = await h.api.request('POST', `/experience-chats/${activityChat}/members/${activityKid.id}/remove`, { token: organiser.token, body: {} });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    const notice = await prisma.message.findFirstOrThrow({ where: { conversationId: activityChat, kind: 'SYSTEM' }, orderBy: { createdAt: 'desc' } });
    assert.equal(notice.body, 'A member was removed from the group chat.');
    const live = await eventually(() => adultSocket.events.find((e) => e.name === 'message:new' && e.payload.message.id === notice.id));
    assert.ok(live && !JSON.stringify(live.payload).includes(activityKid.username));
    const audit = await prisma.auditLog.findFirst({ where: { entityId: activityChat, summary: { contains: activityKid.username } } });
    assert.ok(audit, 'the audit log names the removed member');
    const forOrganiser = await h.api.request('GET', `/experience-chats/${activityChat}/messages`, { token: organiser.token });
    assert.equal(forOrganiser.status, 200);
    const msg = await post(activityKid2.token, activityChat, { body: 'see you there' });
    assert.equal(msg.status, 201);
    const again = await h.api.request('GET', `/experience-chats/${activityChat}/messages`, { token: organiser.token });
    assert.equal(again.body.items.find((m: { id: string }) => m.id === msg.body.id).author.id, activityKid2.id);
    await settle(100);
  });
});
