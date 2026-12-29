import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';

/**
 * The agreed way back in for the owner after losing the authenticator: whoever
 * manages the server sets a temporary code (OWNER_RECOVERY_TOKEN). These tests
 * walk the written procedure (admin manual, section 38) with a code made up for
 * each run, and prove that the code is never stored, returned or logged.
 */
const code = randomBytes(24).toString('hex');
const password = `Practice-${randomBytes(6).toString('hex')}-1`;
const lines: string[] = [];
const real = { log: console.log, error: console.error, warn: console.warn, info: console.info };
const replies: string[] = [];
let api: Api;
let owner: { id: string; email: string };

const recover = async (body: Record<string, unknown>) => {
  const r = await api.request('POST', '/auth/recover-owner', { body: { password, resetTwoFactor: true, ...body } });
  replies.push(JSON.stringify(r.body));
  return r;
};
const state = () => prisma.user.findUniqueOrThrow({ where: { id: owner.id }, select: { passwordHash: true, totpEnabled: true, totpSecret: true } });

before(async () => {
  api = await startApi();
  for (const key of Object.keys(real) as (keyof typeof real)[]) console[key] = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  const m = await api.register('recoverowner');
  await prisma.user.update({ where: { id: m.id }, data: { role: 'ADMIN', totpEnabled: true, totpSecret: 'stored-secret' } });
  owner = { id: m.id, email: m.email };
});
after(async () => {
  Object.assign(console, real);
  delete process.env.OWNER_RECOVERY_TOKEN;
  // Never leave a second owner behind for the other tests.
  await prisma.user.update({ where: { id: owner.id }, data: { role: 'TRAVELER' } });
  await api.close();
});

test('closed while no code is set, and with a code that is too short', async () => {
  delete process.env.OWNER_RECOVERY_TOKEN;
  assert.equal((await api.request('GET', '/auth/recover-owner/status')).body.open, false);
  assert.equal((await recover({ token: code, email: owner.email })).status, 403);
  process.env.OWNER_RECOVERY_TOKEN = 'short-code';
  assert.equal((await recover({ token: 'short-code', email: owner.email })).status, 403);
  assert.equal((await state()).totpEnabled, true);
});

test('only the owner account, only with the right code, and a wrong code or email answers the same', async () => {
  process.env.OWNER_RECOVERY_TOKEN = code;
  const before = await state();
  const wrongCode = await recover({ token: `${code}x`, email: owner.email });
  const unknown = await recover({ token: code, email: 'nobody-here@test.local' });
  const staff = await recover({ token: code, email: ACCOUNTS.michael });
  for (const r of [wrongCode, unknown, staff]) {
    assert.equal(r.status, 401);
    assert.deepEqual(r.body, wrongCode.body);
  }
  assert.deepEqual(await state(), before, 'nothing changed');
  assert.ok(await prisma.loginEvent.count({ where: { email: owner.email, success: false } }) > 0, 'the wrong try is recorded');
});

test('the right code resets the password and two-step sign-in, signs every session out, and is recorded', async () => {
  const session = await api.login(owner.email, 'TestPass-123').catch(() => null);
  const r = await recover({ token: code, email: owner.email });
  assert.deepEqual([r.status, r.body], [200, { ok: true }], 'the answer holds nothing else');
  const now = await state();
  assert.deepEqual([now.totpEnabled, now.totpSecret], [false, null]);
  assert.equal(await prisma.session.count({ where: { userId: owner.id, revokedAt: null } }), 0);
  if (session) assert.equal((await api.request('GET', '/auth/session', { token: session })).status, 401);
  assert.equal((await api.request('POST', '/auth/login', { body: { email: owner.email, password } })).status, 200);
  assert.equal(await prisma.auditLog.count({ where: { entityId: owner.id, summary: { contains: 'recovered with the server recovery token' } } }), 1);
});

test('the code stops working as soon as it is removed from the server', async () => {
  delete process.env.OWNER_RECOVERY_TOKEN;
  assert.equal((await recover({ token: code, email: owner.email })).status, 403);
});

test('the code and the new password are in no reply, log line, audit entry, sign-in record or notification', async () => {
  const stored = JSON.stringify([
    await prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    await prisma.loginEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    await prisma.notification.findMany({ where: { userId: owner.id } }),
    await prisma.platformSetting.findMany(),
  ]);
  for (const secret of [code, password]) {
    for (const text of [stored, ...replies, ...lines]) assert.ok(!text.includes(secret));
  }
});
