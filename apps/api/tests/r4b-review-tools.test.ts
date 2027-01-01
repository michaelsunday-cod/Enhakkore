/**
 * Repair 4 Part B, Step 5: release review tools (B14 and B15).
 *
 * B14: a read-only review, for the owner only, of roles whose saved permissions no longer give what they appear to
 * (limited roles saved before Part A, and permissions that no longer exist). It must match what the server actually
 * grants, count people (deleted accounts left out, other roles taken into account), name nobody and change nothing.
 * Saving a role keeps its safeguards.
 *
 * B15: until 1 January 2027 the team could close a space to one age group. Spaces are open to every age now, so
 * that tool is gone. What is left: a member who lost their place then is still owed a notice that could not be
 * sent. It says nothing about ages, other members or the review, and is never sent twice.
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission } from '@enhakkore/shared';
import { DEMO_PASSWORD, prisma } from './helpers';
import { openAccessDesk, uniq, type Desk } from './acDesk';

let d: Desk;
const T = uniq().replace(/\W/g, '').slice(-8);
const text = (body: unknown) => JSON.stringify(body);
type Who = { token: string; id: string };

function dobFor(age: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - age, now.getUTCMonth(), now.getUTCDate()) - 40 * 86_400_000);
}
async function person(tag: string, age: number | null, name: string) {
  const who = await d.api.register(`r4b5${tag}`);
  await prisma.user.update({ where: { id: who.id }, data: { dateOfBirth: age === null ? null : dobFor(age), name } });
  return who;
}
async function reauth() {
  const step = await d.api.request('POST', '/auth/reauth', { token: d.owner, body: { password: DEMO_PASSWORD } });
  assert.equal(step.status, 200, text(step.body));
  return { 'X-Reauth': step.body.reauthToken as string };
}

/* ------------------------------------------------------------------ B14 ------------------------------------------------------------------ */

const OLD_LIMITED = ['places.view', 'places.edit', 'finance.view', 'bookings.edit', 'enquiries.view', 'enquiries.edit', 'media.delete', 'events.*', 'members.*'];
const roles: Record<string, string> = {};
let onlyOld: Who & { roleId: string };
let twoRoles: Who;

describe('B14: older custom role review', () => {
  before(async () => {
    d = await openAccessDesk();
    onlyOld = await d.withRole(`r4b5old${T}`, OLD_LIMITED, 'OWN');
    roles.old = onlyOld.roleId;
    await prisma.adminRole.update({ where: { id: roles.old }, data: { name: `Older limited ${T}` } });
    // A second person on the same role who also holds a full role that gives finance.view.
    twoRoles = await d.staffWith(`r4b5two${T}`, ['analytics.view']);
    await prisma.userAdminRole.create({ data: { userId: twoRoles.id, roleId: roles.old } });
    await d.addRole(twoRoles.id, ['finance.view'], 'ALL');
    // A deleted account still carrying the role (from before deletion removed roles) is not counted.
    const gone = await d.staffWith(`r4b5gone${T}`, ['analytics.view']);
    await prisma.userAdminRole.create({ data: { userId: gone.id, roleId: roles.old } });
    await prisma.user.update({ where: { id: gone.id }, data: { status: 'DELETED' } });
    roles.cleanLimited = (await prisma.adminRole.create({ data: { name: `Clean limited ${T}`, scope: 'OWN', permissions: JSON.stringify(['places.view', 'places.edit', 'media.view', 'events.view', 'events.edit']) } })).id;
    roles.cleanFull = (await prisma.adminRole.create({ data: { name: `Clean full ${T}`, scope: 'ALL', permissions: JSON.stringify(['finance.view', 'bookings.*', '*']) } })).id;
    roles.legacy = (await prisma.adminRole.create({ data: { name: `Legacy full ${T}`, scope: 'ALL', permissions: JSON.stringify(['finance.view', 'legacy.reports']) } })).id;
  });
  after(async () => { /* the desk closes after B15 */ });

  const review = async () => {
    const r = await d.api.request('GET', '/cc/people/roles/review', { token: d.owner });
    assert.equal(r.status, 200, text(r.body));
    return r.body as { roles: any[]; needingReview: number };
  };
  const roleIn = (body: { roles: any[] }, id: string) => body.roles.find((role) => role.id === id);

  test('roles with ineffective saved permissions are identified, with the reason and what still works', async () => {
    const body = await review();
    const old = roleIn(body, roles.old);
    assert.ok(old.needsReview);
    assert.equal(old.scope, 'OWN');
    const bad = Object.fromEntries(old.ineffective.map((item: any) => [item.key, item]));
    for (const key of ['finance.view', 'bookings.edit', 'enquiries.edit', 'media.delete', 'members.*']) assert.ok(bad[key], `${key} is flagged`);
    assert.match(bad['finance.view'].why, /no owner to check/);
    assert.deepEqual(bad['finance.view'].stillWorks, []);
    // A wildcard in a limited role works only in part: the listing rights work, the rest of the section does not.
    assert.ok(bad['events.*'], 'events.* is flagged as working only in part');
    assert.deepEqual(bad['events.*'].stillWorks.map((w: any) => w.key).sort(), ['events.create', 'events.delete', 'events.edit', 'events.publish', 'events.view']);
    assert.equal(old.ineffective.length, 6, text(old.ineffective.map((i: any) => i.key)));
    // Works on their own listings only: what PARTNER rules allow from this role.
    assert.deepEqual(old.ownOnly.map((item: any) => item.key).sort(), ['enquiries.view', 'events.create', 'events.delete', 'events.edit', 'events.publish', 'events.view', 'places.edit', 'places.view'].sort());
    assert.equal(old.works.length, 0, 'a limited role has no full rights');
    assert.ok(old.ineffective.every((item: any) => item.label && item.why), 'each one is explained in words');
    const legacy = roleIn(body, roles.legacy);
    assert.ok(legacy.needsReview);
    assert.deepEqual(legacy.ineffective.map((item: any) => item.key), ['legacy.reports']);
    assert.match(legacy.ineffective[0].why, /no longer exists/);
    assert.deepEqual(legacy.works.map((item: any) => item.key), ['finance.view']);
  });

  test('roles whose permissions all work are not flagged (wildcards included)', async () => {
    const body = await review();
    for (const id of [roles.cleanLimited, roles.cleanFull]) {
      const role = roleIn(body, id);
      assert.equal(role.needsReview, false, role.name);
      assert.deepEqual(role.ineffective, []);
    }
    assert.ok(body.needingReview >= 2);
  });

  test('people are counted without names: deleted accounts left out, another role that gives the permission is shown', async () => {
    const body = await review();
    const old = roleIn(body, roles.old);
    assert.equal(old.people, 2, 'two live holders; the deleted account is not counted');
    const finance = old.ineffective.find((item: any) => item.key === 'finance.view');
    assert.equal(finance.coveredByAnotherRole, 1, 'one holder gets finance.view from a full role');
    assert.equal(old.ineffective.find((item: any) => item.key === 'bookings.edit').coveredByAnotherRole, 0);
    const raw = text(body);
    for (const who of [onlyOld, twoRoles]) {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: who.id } });
      assert.ok(!raw.includes(user.email) && !raw.includes(user.id) && !raw.includes(user.name), 'no team member is named');
    }
  });

  test('the explanation matches what the server actually grants', async () => {
    const old = roleIn(await review(), roles.old);
    const me = (await d.call('GET', '/cc/me', onlyOld)).body;
    assert.deepEqual([...me.ownPermissions].sort(), old.ownOnly.map((item: any) => item.key).sort(), 'own-listing rights are exactly the ones the review lists');
    for (const item of old.ineffective) {
      const lost = item.key.endsWith('.*') ? [`${item.key.split('.')[0]}.view`, `${item.key.split('.')[0]}.edit`, `${item.key.split('.')[0]}.export`].filter((key) => !item.stillWorks.some((w: any) => w.key === key)) : [item.key];
      for (const key of lost) assert.ok(!me.ownPermissions.includes(key) && !hasPermission(me.permissions.filter((p: string) => !me.ownPermissions.includes(p)), key), `${key} gives nothing`);
    }
    // Real addresses: finance.view gives nothing to the person with only this role, and works for the person whose other role gives it.
    assert.equal((await d.call('GET', '/cc/finance/transactions', onlyOld)).status, 403);
    assert.equal((await d.call('GET', '/cc/finance/transactions', twoRoles)).status, 200);
    // places.view works on their own listings.
    assert.equal((await d.call('GET', '/cc/r/places', onlyOld)).status, 200);
  });

  test('only the owner can open the review', async () => {
    const staffAdmin = await d.staffWith(`r4b5staff${T}`, ['staff.*', 'members.*']);
    const member = await d.api.register(`r4b5m${T}`);
    for (const who of [staffAdmin, onlyOld, member]) {
      const r = await d.call('GET', '/cc/people/roles/review', who);
      assert.ok([401, 403].includes(r.status), `${r.status} ${text(r.body)}`);
      assert.ok(!text(r.body).includes(`Older limited ${T}`));
    }
    assert.equal((await d.api.request('GET', '/cc/people/roles/review', {})).status, 401);
  });

  test('opening the review changes no role, no assignment and writes nothing', async () => {
    const snapshot = async () => text({
      roles: await prisma.adminRole.findMany({ orderBy: { id: 'asc' } }),
      extra: await prisma.userAdminRole.findMany({ orderBy: { id: 'asc' } }),
      users: await prisma.user.findMany({ where: { role: { in: ['STAFF', 'ADMIN'] } }, select: { id: true, role: true, adminRoleId: true, updatedAt: true }, orderBy: { id: 'asc' } }),
      audit: await prisma.auditLog.count(),
    });
    const beforeOpen = await snapshot();
    await review();
    await review();
    assert.equal(await snapshot(), beforeOpen);
  });

  test('saving a role keeps its safeguards: password confirmation, the partner rule, and a before-and-after record', async () => {
    // Without a recent confirmation (a session signed in earlier), saving is refused.
    const owner = await prisma.user.findFirstOrThrow({ where: { role: 'ADMIN', status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    const session = await d.api.login(owner.email);
    await prisma.session.updateMany({ where: { userId: owner.id, revokedAt: null, createdAt: { gte: new Date(Date.now() - 30_000) } }, data: { createdAt: new Date(Date.now() - 3 * 3_600_000) } });
    const refused = await d.api.request('PATCH', `/cc/people/roles/${roles.old}`, { token: session, body: { permissions: ['places.view'] } });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'reauth_required');
    const headers = await reauth();
    const send = (body: unknown) => d.api.request('PATCH', `/cc/people/roles/${roles.old}`, { token: d.owner, headers, body });
    assert.equal((await send({ permissions: [...OLD_LIMITED] })).status, 422, 'an ineffective permission cannot be saved again');
    const kept = await prisma.adminRole.findUniqueOrThrow({ where: { id: roles.old } });
    assert.deepEqual(JSON.parse(kept.permissions), OLD_LIMITED, 'the refused save changed nothing');
    const saved = await send({ permissions: ['places.view', 'places.edit', 'enquiries.view', 'events.view', 'events.create', 'events.edit', 'events.publish', 'events.delete'] });
    assert.equal(saved.status, 200, text(saved.body));
    const line = await prisma.auditLog.findFirstOrThrow({ where: { entityType: 'roles', entityId: roles.old }, orderBy: { createdAt: 'desc' } });
    assert.ok(line.before?.includes('finance.view') && !line.after?.includes('finance.view'), 'before and after are recorded');
    assert.equal(roleIn(await review(), roles.old).needsReview, false, 'after the owner’s own change the role leaves the review list');
    assert.equal(roleIn(await review(), roles.old).people, 2, 'and the people who hold it are unchanged');
  });
});

/* ------------------------------------------------------------------ B15 ------------------------------------------------------------------ */

describe('B15: notices still owed from closures made before spaces opened to every age', () => {
  const NO_AGE = /\b(age|aged|ages|under|over|16|years?|old|child|children|adult|minor)\b/i;
  const KID = `ZqKid${T}`;
  const name = `Space ${T}`;
  let removed: Who[];
  let stayed: Who;
  let safety: Who;
  let viewOnly: Who;
  let id: string;
  const noticesOf = () => prisma.notification.findMany({ where: { dedupeKey: `age-space-closed:${id}` } });
  const send = (who: { token: string }, space = id) => d.call('POST', `/cc/age-reviews/closure-notices/${space}`, who, {});

  before(async () => {
    removed = [await person('k1', 14, KID), await person('k2', 13, `${KID}b`)];
    stayed = await person('ad', 25, `ZqAdult${T}`);
    id = (await prisma.community.create({ data: { slug: `r4b5closed${T}`.toLowerCase(), name, kind: 'GROUP', status: 'PUBLISHED', accessType: 'FREE', createdById: stayed.id } as never })).id;
    await prisma.communityMember.create({ data: { communityId: id, userId: stayed.id, role: 'ADMIN', status: 'ACTIVE' } });
    await prisma.platformSetting.create({ data: { key: `ageReview.closedSpace:${id}`, value: JSON.stringify({ name, kind: 'group', closedAt: new Date().toISOString(), ids: removed.map((m) => m.id) }) } });
    safety = await d.staffWith(`r4b5safe${T}`, ['ages.view', 'ages.edit']);
    viewOnly = await d.staffWith(`r4b5view${T}`, ['ages.view']);
  });
  after(async () => { await d.api.close(); });

  test('the tool that closed a space to one age group is gone', async () => {
    assert.equal((await d.call('GET', '/cc/age-reviews/mixed-spaces', safety)).status, 404);
    for (const action of ['close', 'official', 'notices']) assert.equal((await d.call('POST', `/cc/age-reviews/mixed-spaces/COMMUNITY/${id}/${action}`, safety, { reason: 'Sample reason' })).status, 404, action);
    assert.equal(await prisma.communityMember.count({ where: { communityId: id, status: 'ACTIVE' } }), 1);
  });

  test('the list gives a space name and a count only, to the safety team only', async () => {
    const list = await d.call('GET', '/cc/age-reviews/closure-notices', viewOnly);
    assert.equal(list.status, 200, text(list.body));
    assert.equal(list.body.canDecide, false);
    const row = list.body.items.find((i: { id: string }) => i.id === id);
    assert.deepEqual(Object.keys(row).sort(), ['closedAt', 'id', 'kind', 'name', 'notSent']);
    assert.equal(row.notSent, 2);
    for (const who of removed) assert.ok(!text(list.body).includes(who.id) && !text(list.body).includes(KID));
    const moderator = await d.staffWith(`r4b5mod${T}`, ['communities.*']);
    for (const who of [stayed, moderator]) {
      assert.ok([401, 403].includes((await d.call('GET', '/cc/age-reviews/closure-notices', who)).status));
      assert.ok([401, 403].includes((await send(who)).status));
    }
    assert.equal((await send(viewOnly)).status, 403);
    assert.equal((await send(safety, 'no-such-space')).status, 404);
    assert.equal((await noticesOf()).length, 0, 'nothing was sent');
  });

  test('a notice that cannot be written is reported as not sent; sending again reaches each person once and says nothing about ages', async () => {
    const delegate = prisma.notification as unknown as { create: (...args: unknown[]) => unknown };
    const original = delegate.create;
    delegate.create = async () => { throw new Error('notification store unavailable'); };
    let failed;
    try { failed = await send(safety); } finally { delegate.create = original; }
    assert.deepEqual([failed.body.notified, failed.body.notSent], [0, 2]);
    for (let i = 0; i < 2; i++) {
      const r = await send(safety);
      assert.equal(r.status, 200, text(r.body));
      assert.deepEqual([r.body.notified, r.body.notSent], [2, 0]);
    }
    const notes = await noticesOf();
    assert.deepEqual(notes.map((n) => n.userId).sort(), removed.map((m) => m.id).sort(), 'one each, and nobody who stayed');
    for (const n of notes) {
      assert.equal(n.type, 'SYSTEM_ALERT');
      assert.equal(n.body, `You can no longer take part in the group “${name}” because its access arrangements have changed.`);
      assert.doesNotMatch(`${n.title} ${n.body}`.split(name).join(''), NO_AGE);
      for (const value of [KID, `ZqAdult${T}`, 'review', 'safety']) assert.ok(!`${n.title} ${n.body}`.includes(value));
    }
    assert.ok(!(await d.call('GET', '/cc/age-reviews/closure-notices', safety)).body.items.some((i: { id: string }) => i.id === id), 'off the list once sent');
    const line = await prisma.auditLog.findFirstOrThrow({ where: { entityType: 'communities', entityId: id }, orderBy: { createdAt: 'desc' } });
    assert.match(line.summary, /sent closure notices again .*2 member\(s\) told/);
    assert.ok(!line.summary.includes(KID));
  });
});
