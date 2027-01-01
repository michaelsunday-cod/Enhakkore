import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import { ACCOUNTS, prisma } from './helpers';
import { dobFor, harness, settle, type Harness, type Member } from './p1-child-helpers';

/**
 * Gaming invitation chats (GAME_INVITE) are small private chats: a guest takes part only while the one-to-one
 * rule holds between them and the host now (docs/nearby/AGE_SAFETY_POLICY.md, rules 2 and 3). Two young
 * people or two adults always may; an adult and someone under 18 only while the young one follows the other or
 * is their friend. It is checked on every access (REST, the live channel and notices), so a corrected date of
 * birth or an 18th birthday takes effect at once, and reading never re-opens a closed seat.
 */
let h: Harness;
let admin = '';

/** A UTC calendar date of birth `years` ago, shifted by `days`. */
function dobYearsAgo(years: number, days = 0, now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() + days));
}

/** An open gaming invitation by `host`, accepted by `guests`, with its temporary chat (as POST /gaming/invites + accept make it). */
async function inviteChat(host: Member, guests: Member[]) {
  const invite = await prisma.gameInvite.create({
    data: { kind: 'FRIENDS', requesterId: host.id, game: 'eFootball', platform: 'PlayStation', slotsNeeded: guests.length + 1, slotsRemaining: 1, expiresAt: new Date(Date.now() + 3 * 86_400_000), status: 'OPEN' },
  });
  const chat = await prisma.conversation.create({
    data: {
      kind: 'GAMING',
      subjectType: 'GAME_INVITE',
      subjectId: invite.id,
      title: `eFootball · ${host.name}`,
      expiresAt: new Date(Date.now() + 3 * 86_400_000),
      members: { create: [{ userId: host.id, role: 'ORGANIZER' }, ...guests.map((g) => ({ userId: g.id }))] },
    },
  });
  await prisma.gameInvite.update({ where: { id: invite.id }, data: { conversationId: chat.id } });
  for (const g of guests) await prisma.gameInviteResponse.create({ data: { inviteId: invite.id, userId: g.id, status: 'ACCEPTED' } });
  return { invite, chat: chat.id };
}

const get = (token: string, chat: string) => h.api.request('GET', `/experience-chats/${chat}`, { token });
const post = (token: string, chat: string, body: string) => h.api.request('POST', `/experience-chats/${chat}/messages`, { token, body: { body } });

async function correct(member: Member, age: number) {
  const req = await h.api.request('POST', '/me/date-of-birth/correction', { token: member.token, body: { dateOfBirth: dobFor(age), reason: 'I typed the wrong year when I signed up.' } });
  assert.equal(req.status, 201, JSON.stringify(req.body));
  const ok = await h.api.request('POST', `/cc/age-reviews/${req.body.id}/approve`, { token: admin, body: { note: 'checked' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
}

async function assertShutOut(p: Member, chat: string, label: string) {
  const view = await get(p.token, chat);
  assert.equal(view.status, 200, `${label}: ${JSON.stringify(view.body)}`);
  assert.ok(view.body.historyUntil, `${label}: history only`);
  assert.equal(view.body.canPost, false, `${label}: cannot post`);
  const sent = await post(p.token, chat, 'still here?');
  assert.equal(sent.status, 403, `${label}: ${JSON.stringify(sent.body)}`);
  const seat = await prisma.conversationMember.findFirstOrThrow({ where: { conversationId: chat, userId: p.id } });
  assert.ok(seat.leftAt, `${label}: reading the chat did not re-open the seat`);
  const s = await h.open(p.token);
  assert.equal((await h.join(s.s, chat)).ok, false, `${label}: the live channel refuses to join`);
  s.s.close();
}

before(async () => {
  h = await harness('gi');
  admin = await h.api.login(ACCOUNTS.admin);
});
after(async () => {
  mock.timers.reset();
  await h.close();
});

describe('GAME_INVITE chat after an approved date-of-birth correction', () => {
  test('the HOST turns out to be 14: adult guests lose the chat (REST, live and notices) until the host accepts them; staff still moderate', async () => {
    const host = await h.member('gih', 30);
    const b = await h.member('gib', 30);
    const c = await h.member('gic', 31);
    const { chat } = await inviteChat(host, [b, c]);
    assert.equal((await post(host.token, chat, 'before')).status, 201);

    await correct(host, 14);
    await prisma.notification.deleteMany({ where: { userId: { in: [b.id, c.id] } } });
    assert.equal((await post(host.token, chat, 'just me now')).status, 201, 'it is still the host’s own invitation');
    await settle(300);
    assert.equal(await prisma.notification.count({ where: { userId: { in: [b.id, c.id] }, type: 'CHAT_MESSAGE' } }), 0, 'no notice to a guest who may not take part');
    for (const g of [b, c]) await assertShutOut(g, chat, 'adult guest');
    assert.equal((await get(admin, chat)).status, 200, 'staff keep moderation access');
    await prisma.follow.create({ data: { followerId: host.id, followingId: b.id } });
    assert.equal((await post(b.token, chat, 'thanks')).status, 201, 'the host follows this guest');
    await assertShutOut(c, chat, 'the other guest');
  });

  test('a GUEST turns out to be 14: out until they follow the adult host; the host and the other guest keep their chat', async () => {
    const host = await h.member('gih', 30);
    const b = await h.member('gib', 30);
    const c = await h.member('gic', 31);
    const { chat } = await inviteChat(host, [b, c]);
    assert.equal((await post(b.token, chat, 'before')).status, 201);

    await correct(b, 14);
    await assertShutOut(b, chat, 'guest (now 14)');

    for (const p of [host, c]) {
      const view = await get(p.token, chat);
      assert.equal(view.body.canPost, true, `${p.username} keeps the chat`);
      assert.equal(view.body.historyUntil, null);
      assert.equal((await post(p.token, chat, 'game on')).status, 201);
      const s = await h.open(p.token);
      assert.deepEqual(await h.join(s.s, chat), { ok: true });
      s.s.close();
    }
    await prisma.follow.create({ data: { followerId: b.id, followingId: host.id } });
    assert.equal((await post(b.token, chat, 'back')).status, 201, 'the young guest chose to follow the host');
  });

  test('a young GUEST turns out to be 30: out of the young host’s chat', async () => {
    const host = await h.member('gih', 14);
    const b = await h.member('gib', 15);
    const { chat } = await inviteChat(host, [b]);
    await correct(b, 30);
    await assertShutOut(b, chat, 'guest (now 30)');
    assert.equal((await post(host.token, chat, 'anyone?')).status, 201, 'the young host keeps the chat');
  });
});

describe('GAME_INVITE chat after an 18th birthday (no correction, no seat change)', () => {
  test('the host turning 18 with a young guest: the guest is out, cannot join live, and reading does not re-open', async () => {
    const host = await h.member('gih', 17);
    const b = await h.member('gib', 14);
    await prisma.user.update({ where: { id: host.id }, data: { dateOfBirth: dobYearsAgo(18, 1) } });
    const { chat } = await inviteChat(host, [b]);
    assert.equal((await post(host.token, chat, 'still 17')).status, 201, 'the day before, the chat works');
    assert.equal((await get(b.token, chat)).body.canPost, true);
    // The clock reaches the birthday; nothing is written anywhere (the chat itself is still open).
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
    try {
      await assertShutOut(b, chat, 'young guest');
    } finally {
      mock.timers.reset();
    }
  });

  test('a GUEST turning 18 in a young member’s invitation: that guest is out; the host and the other guest carry on', async () => {
    const host = await h.member('gih', 14);
    const b = await h.member('gib', 17);
    const c = await h.member('gic', 13);
    await prisma.user.update({ where: { id: b.id }, data: { dateOfBirth: dobYearsAgo(18, 1) } });
    const { chat } = await inviteChat(host, [b, c]);
    assert.equal((await post(b.token, chat, 'still 17')).status, 201);
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 86_400_000 });
    try {
      await assertShutOut(b, chat, 'guest (now 18)');
      for (const p of [host, c]) {
        const view = await get(p.token, chat);
        assert.equal(view.body.canPost, true, `${p.username} keeps the chat`);
        assert.equal((await post(p.token, chat, 'game on')).status, 201);
      }
    } finally {
      mock.timers.reset();
    }
  });
});

describe('GAME_INVITE legitimate use', () => {
  test('invitations among young people and among adults work (REST and live)', async () => {
    for (const ages of [[14, 17, 13], [18, 30, 45]]) {
      const host = await h.member('gil', ages[0]!);
      const b = await h.member('gim', ages[1]!);
      const c = await h.member('gin', ages[2]!);
      const { chat } = await inviteChat(host, [b, c]);
      for (const p of [host, b, c]) {
        const view = await get(p.token, chat);
        assert.equal(view.status, 200, JSON.stringify(view.body));
        assert.equal(view.body.canPost, true);
        assert.equal((await post(p.token, chat, 'ready')).status, 201);
        const s = await h.open(p.token);
        assert.deepEqual(await h.join(s.s, chat), { ok: true });
        s.s.close();
      }
    }
  });

  test('a young guest can accept an adult’s invitation only once they follow the adult', async () => {
    const host = await h.member('gio', 30);
    const kid = await h.member('gip', 14);
    const { invite } = await inviteChat(host, []);
    await prisma.gameInviteRecipient.create({ data: { inviteId: invite.id, userId: kid.id } });
    const accept = () => h.api.request('POST', `/gaming/invites/${invite.id}/accept`, { token: kid.token, body: {} });
    const refused = await accept();
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    assert.doesNotMatch(JSON.stringify(refused.body), /\bage\b|16|18|adult|young/i, 'the refusal says nothing about age');
    await prisma.follow.create({ data: { followerId: kid.id, followingId: host.id } });
    assert.equal((await accept()).status, 200);
  });
});
