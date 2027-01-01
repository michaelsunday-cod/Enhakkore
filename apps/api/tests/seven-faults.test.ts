import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { issueSession } from '../src/middleware/auth';
import { deviceKind } from '../src/services/endedDevices';
import { startApi, type Api } from './helpers';

/**
 * Faults found in the release review of 1 January 2027:
 * P1-24 a phone signed out from elsewhere kept its notifications,
 * P1-27 a team code went round a tournament's age limit,
 * P1-28 a blocked member could still join what the other hosts personally.
 */
let api: Api;
const s = Date.now().toString(36);
const day = 86_400_000;
before(async () => {
  api = await startApi();
});
after(async () => {
  await api.close();
  await prisma.$disconnect();
});

const ANDROID = 'okhttp/4.12.0';
const IPHONE = 'Enhakkore/78 CFNetwork/1568.100.1 Darwin/24.0.0';
const BROWSER = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const token = (name: string) => `tok-${s}-${name}-`.padEnd(48, 'x');
const signIn = (id: string, userAgent: string) =>
  issueSession({ id, role: 'TRAVELER' } as never, { ip: '127.0.0.1', headers: { 'user-agent': userAgent } } as never, { remember: true, fullAuth: true } as never);
const registered = async (...names: string[]) => (await prisma.deviceToken.findMany({ where: { token: { in: names.map(token) } } })).map((d) => d.token).sort();
const register = (auth: string, name: string, platform: string) => api.request('POST', '/me/devices', { token: auth, body: { token: token(name), platform } });
const subscribe = (userId: string, name: string) =>
  prisma.pushSubscription.create({ data: { userId, endpoint: `https://fcm.googleapis.com/fcm/send/${s}-${name}`, p256dh: 'k'.repeat(40), auth: 'a'.repeat(16), userAgent: BROWSER } });

test('the kind of device is read from what it called itself when it signed in', () => {
  assert.equal(deviceKind(ANDROID), 'ANDROID');
  assert.equal(deviceKind(IPHONE), 'IOS');
  assert.equal(deviceKind(BROWSER), 'BROWSER');
  assert.equal(deviceKind(null), 'UNKNOWN');
});

test('P1-24 signing out the other devices stops their notifications; a phone still signed in comes back when it is opened', async () => {
  const a = await api.register('p24');
  const other = await api.register('p24x');
  await prisma.session.updateMany({ where: { userId: a.id }, data: { userAgent: BROWSER } });
  const lost = await signIn(a.id, ANDROID);
  const mine = await signIn(a.id, ANDROID);
  for (const [auth, name] of [[lost, 'lost'], [mine, 'mine'], [other.token, 'stranger']] as const) assert.equal((await register(auth, name, 'ANDROID')).status, 200);
  await subscribe(a.id, 'laptop');

  assert.equal((await api.request('POST', '/me/sessions/others/revoke', { token: mine })).status, 200);
  assert.deepEqual(await registered('lost', 'mine', 'stranger'), [token('stranger')]);
  assert.equal(await prisma.pushSubscription.count({ where: { userId: a.id } }), 0, 'the signed-out browser goes quiet too');

  assert.equal((await register(mine, 'mine', 'ANDROID')).status, 200);
  assert.equal((await register(lost, 'lost', 'ANDROID')).status, 401, 'the lost phone cannot register itself again');
  assert.deepEqual(await registered('lost', 'mine'), [token('mine')]);
});

test('P1-24 signing one device out leaves the other kinds alone', async () => {
  const a = await api.register('p24b');
  await prisma.session.updateMany({ where: { userId: a.id }, data: { userAgent: BROWSER } });
  const android = await signIn(a.id, ANDROID);
  const iphone = await signIn(a.id, IPHONE);
  await register(android, 'android', 'ANDROID');
  await register(iphone, 'iphone', 'IOS');
  await subscribe(a.id, 'keep');
  const row = await prisma.session.findFirstOrThrow({ where: { userId: a.id, userAgent: ANDROID } });
  assert.equal((await api.request('POST', `/me/sessions/${row.id}/revoke`, { token: iphone })).status, 200);
  assert.deepEqual(await registered('android', 'iphone'), [token('iphone')]);
  assert.equal(await prisma.pushSubscription.count({ where: { userId: a.id } }), 1);
});

test('P1-24 a new password stops notifications to every phone that was signed in', async () => {
  const a = await api.register('p24c');
  const phone = await signIn(a.id, IPHONE);
  await register(phone, 'pw', 'IOS');
  const { recordPasswordChange } = await import('../src/services/passwordReset');
  await recordPasswordChange(a.id, `New-pass-${s}-1`);
  assert.deepEqual(await registered('pw'), []);
});

const aged = (id: string, years: number | null) => prisma.user.update({ where: { id }, data: { dateOfBirth: years === null ? null : new Date(Date.now() - years * 365.25 * day) } });

test('P1-27 a team code does not go round the age limit', async () => {
  const [cap, kid, unknown, adult] = await Promise.all(['c', 'k', 'u', 'a'].map((x) => api.register(`p27${x}`)));
  await Promise.all([aged(cap!.id, 30), aged(kid!.id, 14), aged(unknown!.id, null), aged(adult!.id, 20)]);
  const make = (slug: string, minAge: number | null) =>
    prisma.tournament.create({ data: { slug: `${slug}-${s}`, title: 'Cup', status: 'REGISTRATION_OPEN', startsAt: new Date(Date.now() + 7 * day), format: 'SQUAD', teamSize: 4, minAge } as never });
  const body = { playerName: 'Player', gameUid: 'UID123', agreedRules: true };
  const limited = await make('p27', 18);
  const captain = await api.request('POST', `/community/tournaments/${limited.slug}/register`, { token: cap!.token, body: { ...body, teamName: 'Team' } });
  assert.equal(captain.status, 201);
  const join = (who: typeof cap, slug = limited.slug, inviteCode = captain.body.inviteCode) =>
    api.request('POST', `/community/tournaments/${slug}/join-team`, { token: who!.token, body: { ...body, inviteCode } });

  const young = await join(kid);
  assert.equal(young.status, 403);
  assert.match(young.body.error.message, /aged 18 and over/);
  const noDate = await join(unknown);
  assert.equal(noDate.status, 403);
  assert.match(noDate.body.error.message, /Add your date of birth/);
  assert.equal(await prisma.tournamentTeamMember.count({ where: { userId: { in: [kid!.id, unknown!.id] } } }), 0);
  assert.equal((await join(adult)).status, 201);

  // No limit set: nothing changes.
  const open = await make('p27o', null);
  const team = await api.request('POST', `/community/tournaments/${open.slug}/register`, { token: cap!.token, body: { ...body, teamName: 'Open' } });
  assert.equal((await join(kid, open.slug, team.body.inviteCode)).status, 201);
});

const block = async (from: { token: string }, userId: string) => assert.ok((await api.request('POST', '/community/blocks', { token: from.token, body: { userId } })).status < 300);
const gathering = (slug: string, hostId: string, extra = {}) =>
  prisma.gathering.create({ data: { shareCode: `${slug}${s}`, slug: `${slug}-${s}`, title: 'Evening', description: 'Drinks.', hostId, startsAt: new Date(Date.now() + 5 * day), status: 'PUBLISHED', visibility: 'PUBLIC', chatEnabled: true, ...extra } });
const rsvp = (slug: string, who: { token: string }, status = 'GOING') => api.request('POST', `/community/xp/gatherings/${slug}/rsvp`, { token: who.token, body: { status } });

test('P1-28 a block by either side closes a gathering, without saying why', async () => {
  const [host, blocked, blocker, guest] = await Promise.all(['h', 'o', 'b', 'g'].map((x) => api.register(`p28${x}`)));
  await block(host!, blocked!.id);
  await block(blocker!, host!.id);
  const g = await gathering('p28', host!.id);
  for (const who of [blocked!, blocker!]) {
    for (const status of ['GOING', 'MAYBE']) {
      const r = await rsvp(g.slug, who, status);
      assert.equal(r.status, 404);
      assert.equal(r.body.error.message, 'That experience is not available.');
      assert.doesNotMatch(JSON.stringify(r.body), /block/i);
    }
  }
  assert.equal(await prisma.gatheringRsvp.count({ where: { gatheringId: g.id } }), 0);
  assert.equal((await rsvp(g.slug, guest!)).status, 200);
});

test('P1-28 someone already going keeps the place and can leave; a blocked member never moves up from the waiting list', async () => {
  const [host, going, waiting, next] = await Promise.all(['h2', 'w1', 'w2', 'w3'].map((x) => api.register(`p28${x}`)));
  const g = await gathering('p28w', host!.id, { capacity: 1 });
  assert.equal((await rsvp(g.slug, going!)).body.status, 'GOING');
  assert.equal((await rsvp(g.slug, waiting!)).body.status, 'WAITLIST');
  assert.equal((await rsvp(g.slug, next!)).body.status, 'WAITLIST');
  await block(host!, going!.id);
  await block(host!, waiting!.id);
  const status = async (who: { id: string }) => (await prisma.gatheringRsvp.findFirstOrThrow({ where: { gatheringId: g.id, userId: who.id } })).status;
  assert.equal((await rsvp(g.slug, going!)).status, 200);
  assert.equal(await status(going!), 'GOING');
  assert.equal((await rsvp(g.slug, going!, 'NOT_GOING')).status, 200);
  assert.equal(await status(waiting!), 'WAITLIST');
  assert.equal(await status(next!), 'GOING');
  assert.equal((await rsvp(g.slug, going!)).status, 404, 'having left, they cannot come back in');
});

test("P1-28 a member's own activity is closed to them, by its sessions and by Join; the team's activities stay open", async () => {
  const [host, other, early] = await Promise.all(['h3', 'o3', 'e3'].map((x) => api.register(`p28${x}`)));
  const make = async (slug: string, organiser: string | null) => {
    const a = await prisma.activity.create({ data: { slug: `${slug}-${s}`, title: 'Walk', description: 'A walk.', source: organiser ? 'MEMBER' : 'ADMIN', organiserName: 'Host', organiserUserId: organiser, createdById: organiser, status: 'PUBLISHED', startsAt: new Date(Date.now() + 3 * day) } as never });
    return { a, ses: await prisma.activitySession.create({ data: { activityId: a.id, startsAt: new Date(Date.now() + 3 * day) } }) };
  };
  const own = await make('p28a', host!.id);
  const team = await make('p28t', null);
  assert.equal((await api.request('POST', `/community/sessions/${own.ses.id}/register`, { token: early!.token })).status, 201);
  assert.ok((await api.request('POST', `/community/activities/${own.a.slug}/join`, { token: early!.token, body: {} })).status < 300);
  await block(host!, other!.id);
  await block(host!, early!.id);

  const session = await api.request('POST', `/community/sessions/${own.ses.id}/register`, { token: other!.token });
  assert.equal(session.status, 404);
  assert.equal(session.body.error.message, 'That session is not available.');
  const join = await api.request('POST', `/community/activities/${own.a.slug}/join`, { token: other!.token, body: {} });
  assert.equal(join.status, 404);
  assert.equal(await prisma.activityParticipant.count({ where: { activityId: own.a.id, userId: other!.id } }), 0);

  // Already in before the block: the host decides, so asking again changes nothing.
  assert.equal((await api.request('POST', `/community/sessions/${own.ses.id}/register`, { token: early!.token })).status, 201);
  assert.ok((await api.request('POST', `/community/activities/${own.a.slug}/join`, { token: early!.token, body: {} })).status < 300);
  assert.equal((await api.request('POST', `/community/sessions/${team.ses.id}/register`, { token: other!.token })).status, 201);
});
