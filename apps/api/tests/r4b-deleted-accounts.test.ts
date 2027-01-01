import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { DEMO_PASSWORD, prisma } from './helpers';
import { openAccessDesk, uniq, type Desk } from './acDesk';
import { createPasswordLink } from '../src/services/passwordReset';

/**
 * Repair 4 Part B, Step 1: deleted accounts and children's safety (B1, B2, B3, B17).
 *
 * B1  A deleted account stays deleted: no status route, password link, reset path or sign-in brings it
 *     back, also for an account a team member reactivated before this repair.
 * B2  Spaces are open to every age. When a host under 16 deletes their account nobody loses a place and the
 *     space carries on, but it takes no new members until the safety team has looked at it. The team is told
 *     once, with a count and no child's name. Messages held back by an older record stay held back.
 * B3  A deleted account is never staff or an approved host.
 * B17 Deletion removes the staff type and every extra role; deleted accounts are left out of the team.
 */
let d: Desk;
let owner: { token: string };
const PASSWORD = 'TestPass-123';
type Who = { token: string; id?: string };

before(async () => { d = await openAccessDesk(); owner = { token: d.owner }; });
after(async () => { await d.api.close(); });

/** A date of birth that makes someone `age` today, `daysPast` days after their birthday. */
function dobFor(age: number, daysPast = 40) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - age, now.getUTCMonth(), now.getUTCDate()) - daysPast * 86400_000);
}
async function person(tag: string, age: number | null, daysPast = 40) {
  const m = await d.api.register(`r4b-${tag}`);
  const name = `R4B ${tag} ${uniq()}`;
  await prisma.user.update({ where: { id: m.id }, data: { dateOfBirth: age === null ? null : dobFor(age, daysPast), name } });
  return { ...m, name };
}
const del = async (who: Who) => (await d.call('POST', '/me/delete-account', who, { password: PASSWORD, confirm: 'DELETE' })).status;
const community = (createdById: string, extra: Record<string, unknown> = {}) =>
  prisma.community.create({ data: { slug: `r4b-${uniq()}`.toLowerCase(), name: `R4B group ${uniq()}`, summary: 'Sample group for the tests', kind: 'COMMUNITY', status: 'PUBLISHED', chatEnabled: true, createdById, ...extra } });
const joinCommunity = (slug: string, who: Who) => d.call('POST', `/community/xp/communities/${slug}/join`, who, {});
const chatOf = async (type: string, id: string) => (await prisma.conversation.findFirst({ where: { subjectType: type, subjectId: id } }))!;
const read = async (chatId: string, who: Who) => {
  const r = await d.call('GET', `/experience-chats/${chatId}/messages`, who);
  return { status: r.status, text: JSON.stringify(r.body?.items ?? []) };
};
const post = (chatId: string, who: Who, body: string) => d.call('POST', `/experience-chats/${chatId}/messages`, who, { body });
const pause = (ms = 400) => new Promise((r) => setTimeout(r, ms));
async function safetyTeam() {
  return d.withRole(`r4b-ages-${uniq()}`, ['ages.view', 'ages.edit']);
}

describe('B1: a deleted account cannot come back', () => {
  test('neither status route reactivates a deleted account', async () => {
    const m = await person('b1-status', 30);
    assert.equal(await del(m), 200);
    const team = await d.withRole('r4b-members', ['members.view', 'members.edit']);
    const cc = await d.call('POST', `/cc/people/members/${m.id}/status`, team, { status: 'ACTIVE', reason: 'Sample' });
    assert.equal(cc.status, 422, JSON.stringify(cc.body));
    assert.equal(cc.body.error.code, 'account_deleted');
    const admin = await d.call('POST', `/admin/users/${m.id}/status`, owner, { status: 'ACTIVE', reason: 'Sample' });
    assert.equal(admin.status, 422, JSON.stringify(admin.body));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).status, 'DELETED');
  });

  test('the staff password link refuses a deleted account and creates no token', async () => {
    const m = await person('b1-link', 30);
    assert.equal(await del(m), 200);
    const team = await d.withRole('r4b-link', ['members.view', 'members.edit']);
    const r = await d.call('POST', `/cc/people/people/${m.id}/password-link`, team, {});
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(await prisma.passwordResetToken.count({ where: { userId: m.id } }), 0);
    await assert.rejects(() => createPasswordLink(m.id, 2));
  });

  test('an account reactivated before the fix (erased address) cannot reset, sign in or use a session', async () => {
    const m = await person('b1-old', 30);
    // What a reactivation before this repair left behind: status ACTIVE, the erased address, a known password.
    const erased = `deleted-${m.id}@deleted.invalid`;
    await prisma.user.update({ where: { id: m.id }, data: { email: erased, status: 'ACTIVE', name: 'Deleted member' } });
    const login = await d.api.request('POST', '/auth/login', { body: { email: erased, password: PASSWORD } });
    assert.equal(login.status, 401, JSON.stringify(login.body));
    // The session made before it was erased no longer works either.
    assert.equal((await d.call('GET', '/me', m)).status, 401);
    await assert.rejects(() => createPasswordLink(m.id, 2));
    await d.api.request('POST', '/auth/forgot-password', { body: { email: erased } });
    await pause();
    assert.equal(await prisma.passwordResetToken.count({ where: { userId: m.id } }), 0);
  });

  test('the person can register again with the same email: a new, separate account', async () => {
    const m = await person('b1-again', 30);
    const email = (await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).email;
    assert.equal(await del(m), 200);
    const again = await d.api.request('POST', '/auth/register', { body: { name: 'Returning member', email, password: PASSWORD, dateOfBirth: '1990-01-01', country: 'Tanzania', acceptedTerms: true } });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.notEqual(again.body.user.id, m.id);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).status, 'DELETED');
  });
});

describe('B3 and B17: a deleted account is never staff or an approved host', () => {
  test('deletion removes the staff type and every extra role; the team list and role counts leave it out', async () => {
    for (const scope of ['ALL', 'OWN'] as const) {
      const staff = await d.withRole(`r4b-del-${scope.toLowerCase()}`, ['communities.view'], scope);
      await prisma.user.update({ where: { id: staff.id }, data: { passwordHash: await bcrypt.hash(PASSWORD, 4) } });
      const extra = await d.addRole(staff.id, ['gaming.view']);
      assert.equal(await del(staff), 200);
      const row = await prisma.user.findUniqueOrThrow({ where: { id: staff.id }, include: { extraRoles: true } });
      assert.equal(row.role, 'TRAVELER');
      assert.equal(row.adminRoleId, null);
      assert.equal(row.extraRoles.length, 0);
      const list = await d.call('GET', '/cc/people/staff', owner);
      assert.ok(!JSON.stringify(list.body).includes(staff.id), `${scope}: deleted account listed as staff`);
      const roles = await d.call('GET', '/cc/people/roles', owner);
      assert.equal(roles.body.roles.find((r: any) => r.id === staff.roleId)?._count.users, 0);
      assert.equal(await prisma.userAdminRole.count({ where: { roleId: extra.id } }), 0);
    }
  });

  test('a deleted account from before the fix is left out of the team, its role can be deleted, and it is no longer staff', async () => {
    const staff = await d.withRole('r4b-old-staff', ['communities.view']);
    const extra = await d.addRole(staff.id, ['gaming.view']);
    // What a deletion before this repair left: status DELETED, role STAFF, the extra role still attached.
    await prisma.user.update({ where: { id: staff.id }, data: { status: 'DELETED', email: `deleted-${staff.id}@deleted.invalid`, adminRoleId: null } });
    const list = await d.call('GET', '/cc/people/staff', owner);
    assert.ok(!JSON.stringify(list.body).includes(staff.id));
    // Only a deleted account still holds the extra role: the role can be deleted, and the deleted account loses it.
    const step = await d.api.request('POST', '/auth/reauth', { token: owner.token, body: { password: DEMO_PASSWORD } });
    const gone = await d.api.request('DELETE', `/cc/people/roles/${extra.id}?confirm=yes`, { token: owner.token, headers: { 'X-Reauth': step.body.reauthToken } });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal(await prisma.adminRole.count({ where: { id: extra.id } }), 0);
  });
});

describe('B2: a space whose young host deleted their account', () => {
  test('community: everyone keeps their place, joining pauses for every age, the team is told once, and review resumes joining', async () => {
    const host = await person('b2-host', 14);
    const kid = await person('b2-kid', 13);
    const adult = await person('b2-in', 30);
    const team = await safetyTeam();
    const c = await community(host.id);
    for (const who of [host, kid, adult]) assert.equal((await joinCommunity(c.slug, who)).status, 200);
    const chat = await chatOf('COMMUNITY', c.id);
    await prisma.notification.deleteMany({ where: { userId: team.id } });
    assert.equal(await del(host), 200);

    for (const who of [kid, adult]) {
      assert.equal((await prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: c.id, userId: who.id } } }))?.status, 'ACTIVE');
      assert.equal((await post(chat.id, who, `after the host left ${who.id}`)).status, 201);
    }
    assert.ok((await read(chat.id, adult)).text.includes(`after the host left ${kid.id}`));
    const kid2 = await person('b2-kid2', 12);
    const adult2 = await person('b2-adult', 30);
    for (const who of [kid2, adult2]) {
      const paused = await joinCommunity(c.slug, who);
      assert.equal(paused.status, 403, JSON.stringify(paused.body));
      assert.equal(paused.body.error.code, 'space_paused');
      assert.doesNotMatch(JSON.stringify(paused.body), /\bage\b|under|16|child|young/i);
    }
    const notices = await prisma.notification.findMany({ where: { userId: team.id, title: 'A space run by a young member has no host' } });
    assert.equal(notices.length, 1);
    assert.ok(notices[0].body.includes(c.name));
    assert.ok(notices[0].body.includes('People still in it: 2.'), notices[0].body);
    for (const who of [kid, kid2, host]) assert.ok(!notices[0].body.includes(who.name));
    const list = await d.call('GET', '/cc/age-reviews/spaces', team);
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const row = list.body.items.find((i: any) => i.id === c.id);
    assert.equal(row.paused, true);
    assert.deepEqual(row.counts, { under16: 1, sixteenPlus: 1, unknown: 0 });
    assert.equal(JSON.stringify(row).includes(kid.name), false);
    assert.equal((await d.call('POST', `/cc/age-reviews/spaces/COMMUNITY/${c.id}/review`, team, {})).status, 200);
    for (const who of [kid2, adult2]) assert.equal((await joinCommunity(c.slug, who)).status, 200);
  });

  test('a birthday changes nothing in a group: a member who turns 16 keeps their place, messages and notices', async () => {
    const host = await person('gap-host', 14);
    const kid = await person('gap-kid', 13);
    const aged = await person('gap-aged', 15);
    const c = await community(host.id);
    for (const who of [kid, aged]) assert.equal((await joinCommunity(c.slug, who)).status, 200);
    const chat = await chatOf('COMMUNITY', c.id);
    await prisma.user.update({ where: { id: aged.id }, data: { dateOfBirth: dobFor(16, 1) } });
    assert.equal((await post(chat.id, kid, 'after their birthday')).status, 201);
    assert.ok((await read(chat.id, aged)).text.includes('after their birthday'));
    assert.equal((await post(chat.id, aged, 'still here')).status, 201);
  });

  test('messages held back by a record made before spaces opened to every age stay hidden until the team shows them', async () => {
    const host = await person('pre-host', 14);
    const kid = await person('pre-kid', 13);
    const adult = await person('pre-adult', 30);
    const team = await safetyTeam();
    const c = await community(host.id);
    assert.equal((await joinCommunity(c.slug, kid)).status, 200);
    const chat = await chatOf('COMMUNITY', c.id);
    assert.equal(await del(host), 200);
    const key = `ageSafety.space:COMMUNITY:${c.id}`;
    const record = JSON.parse((await prisma.platformSetting.findUniqueOrThrow({ where: { key } })).value);
    assert.deepEqual(record.gapAuthorIds, [], 'new records hold nothing back');
    await prisma.platformSetting.update({ where: { key }, data: { value: JSON.stringify({ ...record, gapAuthorIds: [adult.id] }) } });
    await prisma.message.create({ data: { conversationId: chat.id, userId: adult.id, body: 'adult gap message', kind: 'TEXT', createdAt: new Date(Date.now() + 1000) } });
    const kidView = await read(chat.id, kid);
    assert.equal(kidView.status, 200);
    assert.ok(!kidView.text.includes('adult gap message'));
    const row = (await d.call('GET', '/cc/age-reviews/spaces', team)).body.items.find((i: any) => i.id === c.id);
    assert.equal(row.hiddenMessages, 1);
    assert.equal((await d.call('POST', `/cc/age-reviews/spaces/COMMUNITY/${c.id}/review`, team, { showHiddenMessages: true })).status, 200);
    assert.ok((await read(chat.id, kid)).text.includes('adult gap message'));
  });

  test('gaming groups, gatherings, member activities, study groups and groups: joining waits for the review, for every age; members stay', async () => {
    const tries: [string, (who: Who) => Promise<{ status: number; body: any }>][] = [];
    const hostOf = async (tag: string) => person(`all-${tag}`, 14);
    const gg = await hostOf('gg');
    const inside = await person('all-inside', 30);
    const group = await prisma.gamingGroup.create({ data: { slug: `r4b-gg-${uniq()}`.toLowerCase(), kind: 'SQUAD', name: `R4B squad ${uniq()}`, ownerId: gg.id } });
    for (const [userId, role] of [[gg.id, 'OWNER'], [inside.id, 'MEMBER']]) await prisma.gamingGroupMember.create({ data: { groupId: group.id, userId, status: 'ACTIVE', role } });
    tries.push(['gaming group', (who) => d.call('POST', `/gaming/groups/${group.slug}/join`, who, {})]);
    const ga = await hostOf('ga');
    const g = await prisma.gathering.create({ data: { slug: `r4b-ga-${uniq()}`.toLowerCase(), title: 'R4B gathering', description: 'Sample', hostId: ga.id, startsAt: new Date(Date.now() + 5 * 86400_000), status: 'PUBLISHED', shareCode: uniq() } as any });
    tries.push(['gathering', (who) => d.call('POST', `/community/xp/gatherings/${g.slug}/rsvp`, who, { status: 'GOING' })]);
    const ac = await hostOf('ac');
    const a = await prisma.activity.create({ data: { slug: `r4b-ac-${uniq()}`.toLowerCase(), title: 'R4B activity', description: 'Sample', status: 'PUBLISHED', source: 'COMMUNITY', organiserName: 'Organiser', organiserUserId: ac.id, startsAt: new Date(Date.now() + 5 * 86400_000), chatEnabled: true } });
    tries.push(['activity', (who) => d.call('POST', `/community/activities/${a.slug}/join`, who, {})]);
    const hosts = [gg, ga, ac];
    for (const kind of ['STUDY_GROUP', 'GROUP'] as const) {
      const host = await hostOf(kind.toLowerCase());
      hosts.push(host);
      const c = await community(host.id, { kind });
      tries.push([kind, (who) => joinCommunity(c.slug, who)]);
    }
    for (const host of hosts) assert.equal(await del(host), 200);
    assert.equal((await prisma.gamingGroupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId: inside.id } } }))?.status, 'ACTIVE');
    const kid = await person('all-kid', 13);
    const adult = await person('all-adult', 30);
    for (const [label, join] of tries) for (const who of [kid, adult]) {
      const r = await join(who);
      assert.equal(r.status, 403, `${label}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.error.code, 'space_paused', label);
    }
  });

  test('a space whose host was 16 or older, and an official community, carry on and let everyone join', async () => {
    const host = await person('ad-host', 30);
    const adult = await person('ad-member', 30);
    const kid = await person('ad-kid', 13);
    const c = await community(host.id);
    const official = await community(host.id, { official: true });
    assert.equal((await joinCommunity(c.slug, adult)).status, 200);
    assert.equal(await del(host), 200);
    assert.equal((await prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: c.id, userId: adult.id } } }))?.status, 'ACTIVE');
    for (const space of [c, official]) assert.equal((await joinCommunity(space.slug, kid)).status, 200);
  });
});
