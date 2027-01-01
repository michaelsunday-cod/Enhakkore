import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join as path } from 'node:path';
import { after, before, describe, mock, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { toTrip } from '../src/routes/public';
import { prisma, startApi, type Api } from './helpers';

/**
 * The website audit: joining private communities, what "reviewed" means, trips
 * that have ended, refused chats, and the page wiring behind them.
 */
const stamp = Date.now().toString(36);
const WEB = path(__dirname, '../../web/src');
const web = (file: string) => readFileSync(path(WEB, file), 'utf8');
type Who = { token: string; id: string };
let api: Api;
let owner: Who;
let n = 0;

const PASSWORD = 'open-sesame-9';
before(async () => { api = await startApi(); owner = await api.register('awdowner'); });
after(async () => { mock.timers.reset(); await api.close(); await prisma.$disconnect(); });

async function privateGroup() {
  n += 1;
  const c = await prisma.community.create({ data: { slug: `awd-${stamp}-${n}`, name: `AWD ${stamp} ${n}`, kind: 'COMMUNITY', status: 'PUBLISHED', accessType: 'PRIVATE', chatEnabled: true, passwordHash: await bcrypt.hash(PASSWORD, 4) } });
  await prisma.communityMember.create({ data: { communityId: c.id, userId: owner.id, status: 'ACTIVE', role: 'OWNER' } });
  await prisma.communityAnnouncement.create({ data: { communityId: c.id, authorId: owner.id, title: `Inside ${c.slug}`, body: 'For members only' } });
  return c;
}
const joinBy = (slug: string, who: Who, body: Record<string, unknown>) => api.request('POST', `/community/groups/${slug}/join`, { token: who.token, body });
const page = async (slug: string, who: Who) => JSON.stringify((await api.request('GET', `/public/xp/communities/${slug}`, { token: who.token })).body);
const membership = (communityId: string, who: Who) => prisma.communityMember.findUnique({ where: { communityId_userId: { communityId, userId: who.id } } });
async function invite(slug: string, body: Record<string, unknown> = {}) {
  const r = await api.request('POST', `/community/groups/${slug}/invites`, { token: owner.token, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { link: string; token: string };
}
const row = (token: string) => ({ tokenHash: createHash('sha256').update(token).digest('hex') });

describe('joining a private community', () => {
  test('the right password lets someone in, and only then do they see inside', async () => {
    const c = await privateGroup();
    const m = await api.register('awdpw');
    for (const body of [{}, { password: 'not-the-password' }]) {
      assert.equal((await joinBy(c.slug, m, body)).status, 403);
      assert.equal(await membership(c.id, m), null);
      assert.ok(!(await page(c.slug, m)).includes(`Inside ${c.slug}`));
    }
    const ok = await joinBy(c.slug, m, { password: PASSWORD });
    assert.equal(ok.status < 300 && ok.body.joined, true, JSON.stringify(ok.body));
    assert.equal((await membership(c.id, m))?.status, 'ACTIVE');
    assert.ok((await page(c.slug, m)).includes(`Inside ${c.slug}`));
  });

  test('the plain join the page used to send never opens a private community', async () => {
    const c = await privateGroup();
    const m = await api.register('awdplain');
    const r = await api.request('POST', `/community/xp/communities/${c.slug}/join`, { token: m.token, body: { password: PASSWORD } });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'private_group');
    assert.equal(await membership(c.id, m), null);
  });

  test('the invitation link opens that community page and works once per allowed use', async () => {
    const c = await privateGroup();
    const [a, b] = [await api.register('awdinv'), await api.register('awdinv2')];
    const made = await invite(c.slug, { maxUses: 1 });
    assert.ok(new URL(made.link).pathname.endsWith(`/experiences/communities/${c.slug}`));
    assert.equal(new URL(made.link).searchParams.get('invite'), made.token);
    assert.equal((await joinBy(c.slug, a, { invite: made.token })).body.joined, true);
    const second = await joinBy(c.slug, b, { invite: made.token });
    assert.equal(second.status, 403);
    // The page offers the password after this code; 'private_group' and refusals about the person have their own.
    assert.equal(second.body.error.code, 'forbidden');
    assert.equal(await membership(c.id, b), null);
  });

  test('expired, withdrawn, made-up and other communities’ invitations are refused', async () => {
    const [c, other] = [await privateGroup(), await privateGroup()];
    const m = await api.register('awdbad');
    const expired = await invite(c.slug);
    await prisma.communityInvite.update({ where: row(expired.token), data: { expiresAt: new Date(Date.now() - 1000) } });
    const withdrawn = await invite(c.slug);
    const { id } = await prisma.communityInvite.findUniqueOrThrow({ where: row(withdrawn.token) });
    assert.equal((await api.request('DELETE', `/community/groups/${c.slug}/invites/${id}`, { token: owner.token })).status, 200);
    const foreign = await invite(other.slug);
    for (const [why, token] of [['expired', expired.token], ['withdrawn', withdrawn.token], ['made up', 'x'.repeat(24)], ['another community', foreign.token]] as const) {
      const r = await joinBy(c.slug, m, { invite: token });
      assert.equal(r.status, 403, why);
      assert.ok(!(await page(c.slug, m)).includes(`Inside ${c.slug}`), why);
    }
    assert.equal(await membership(c.id, m), null);
    assert.equal((await prisma.communityInvite.findUniqueOrThrow({ where: row(foreign.token) })).uses, 0);
  });

  test('a removed or declined member cannot return with the password or an invitation, nor use one up', async () => {
    const c = await privateGroup();
    const good = await invite(c.slug);
    for (const status of ['REMOVED', 'BANNED', 'DECLINED']) {
      const m = await api.register(`awd${status.slice(0, 3).toLowerCase()}`);
      await prisma.communityMember.create({ data: { communityId: c.id, userId: m.id, status, role: 'MEMBER' } });
      for (const body of [{ password: PASSWORD }, { invite: good.token }]) assert.equal((await joinBy(c.slug, m, body)).status, 403, status);
      assert.equal((await membership(c.id, m))?.status, status);
      assert.ok(!(await page(c.slug, m)).includes(`Inside ${c.slug}`), status);
    }
    assert.equal((await prisma.communityInvite.findUniqueOrThrow({ where: row(good.token) })).uses, 0);
  });

  test('someone still waiting sees nothing inside', async () => {
    const c = await privateGroup();
    const m = await api.register('awdwait');
    await prisma.communityMember.create({ data: { communityId: c.id, userId: m.id, status: 'PENDING', role: 'MEMBER' } });
    assert.ok(!(await page(c.slug, m)).includes(`Inside ${c.slug}`));
  });

  test('only its admins can make invitation links, and signing in is required', async () => {
    const c = await privateGroup();
    const m = await api.register('awdnoadm');
    await joinBy(c.slug, m, { password: PASSWORD });
    assert.equal((await api.request('POST', `/community/groups/${c.slug}/invites`, { token: m.token, body: {} })).status, 403);
    assert.equal((await api.request('POST', `/community/groups/${c.slug}/join`, { body: { password: PASSWORD } })).status, 401);
  });
});

describe('trips that have ended', () => {
  const at = (iso: string) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(iso) }); };
  const trip = (stage: string | null, dates: Record<string, unknown>[]) => toTrip({ stage, basePrice: 100, departures: dates.map((d, i) => ({ id: `d${i}`, capacity: 10, seatsBooked: 0, status: 'OPEN', bookingDeadline: null, ...d })) });
  // As the admin form stores a day: midnight UTC, 03:00 in East Africa.
  const DATES = { startDate: new Date('2026-03-06T00:00:00Z'), endDate: new Date('2026-03-08T00:00:00Z') };
  after(() => mock.timers.reset());

  test('a trip lasts to the end of its last day in East Africa', () => {
    for (const [now, past] of [['2026-03-08T00:30:00Z', false], ['2026-03-08T20:59:59Z', false], ['2026-03-08T21:00:01Z', true]] as const) {
      at(now);
      const t = trip('REGISTRATION_OPEN', [DATES]);
      assert.equal(t.isPast, past, now);
      assert.equal(t.stage, past ? 'COMPLETED' : 'REGISTRATION_OPEN', now);
      assert.equal(t.departures[0].bookable, false, now);
    }
  });

  test('a late-evening end counts on its East Africa day, not the UTC one', () => {
    at('2026-03-09T00:00:00Z');
    // 22:30 UTC on the 8th is already the 9th in East Africa.
    assert.equal(trip('REGISTRATION_OPEN', [{ ...DATES, endDate: new Date('2026-03-08T22:30:00Z') }]).isPast, false);
  });

  test('one departure over and one to come stays open; cancelled stays cancelled; no dates stays as set', () => {
    at('2026-04-01T09:00:00Z');
    const later = { startDate: new Date('2026-05-01T00:00:00Z'), endDate: new Date('2026-05-03T00:00:00Z') };
    assert.equal(trip('REGISTRATION_OPEN', [DATES, later]).stage, 'REGISTRATION_OPEN');
    assert.equal(trip('CANCELLED', [DATES]).stage, 'CANCELLED');
    assert.equal(trip(null, [DATES]).stage, 'COMPLETED');
    assert.equal(trip('REGISTRATION_OPEN', []).stage, 'REGISTRATION_OPEN');
  });

  test('a departure is shown as open exactly as long as the server takes applications', () => {
    // A picked day is stored as midnight UTC, and applications close at the end of that day in East Africa (23:59 EAT = 20:59 UTC).
    const d = { startDate: new Date('2026-05-10T00:00:00Z'), endDate: new Date('2026-05-12T00:00:00Z'), bookingDeadline: new Date('2026-05-01T00:00:00Z') };
    at('2026-05-01T20:59:00Z');
    assert.equal(trip('REGISTRATION_OPEN', [d]).departures[0].bookable, true);
    at('2026-05-01T21:01:00Z');
    assert.equal(trip('REGISTRATION_OPEN', [d]).departures[0].bookable, false);
  });
});

describe('a refused chat', () => {
  test('is refused without saying anything about the chat', async () => {
    const c = await privateGroup();
    const opened = await api.request('POST', '/experience-chats/open', { token: owner.token, body: { subjectType: 'COMMUNITY', subjectId: c.id } });
    assert.ok(opened.body.id, JSON.stringify(opened.body));
    const m = await api.register('awdchat');
    const answers = [
      await api.request('POST', '/experience-chats/open', { token: m.token, body: { subjectType: 'COMMUNITY', subjectId: c.id } }),
      await api.request('GET', `/experience-chats/${opened.body.id}`, { token: m.token }),
      await api.request('GET', `/experience-chats/${opened.body.id}/messages`, { token: m.token }),
      await api.request('GET', '/experience-chats/no-such-chat', { token: m.token }),
    ];
    for (const r of answers) {
      assert.ok([403, 404].includes(r.status), String(r.status));
      assert.ok(!JSON.stringify(r.body).includes(c.name));
    }
  });
});

/** The website has no component tests, so these read its source for the connections that were missing. */
describe('website wiring', () => {
  test('a private community page posts the password or the invitation to the route that checks them', () => {
    const form = web('components/xp/PrivateJoin.tsx');
    assert.match(form, /\/community\/groups\/\$\{slug\}\/join`, useInviteNow \? \{ invite \} : \{ password \}/);
    const view = web('components/xp/CommunityView.tsx');
    assert.match(view, /<PrivateJoin /);
    assert.doesNotMatch(view, /url = window\.location\.href/, 'sharing never passes on the invitation in the address');
    assert.match(view, /signin\?next=\$\{encodeURIComponent\(communityPath\(c\.slug, inviteTokenFrom/);
  });

  test('a trip page takes its label from the dates, and offers Join Trip only while a departure is open', () => {
    const trip = web('app/travel/[slug]/page.tsx');
    assert.match(trip, /tripStageLabel\(trip\.stage, trip\.departures\)/);
    assert.match(trip, /\{canJoin && <a href="#join"/);
  });

  test('no page says every activity is reviewed: small free ones go live at once', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (name.endsWith('.tsx') && /every (activity|submission|experience) (is|are)( still)? reviewed|activities appear once they have been reviewed/i.test(readFileSync(file, 'utf8'))) hits.push(file);
      }
    };
    walk(WEB);
    assert.deepEqual(hits, []);
    for (const file of ['app/activities/page.tsx', 'app/activities/host/page.tsx', 'app/faq/page.tsx']) assert.match(web(file), /ACTIVITY_REVIEW_SUMMARY/, file);
  });

  test('the bars pinned at the bottom are marked, and nothing of Nia floats over them', () => {
    for (const file of ['components/xp/ActivityJoin.tsx', 'components/host/HostBuilder.tsx', 'app/events/[slug]/page.tsx', 'app/explore/[slug]/page.tsx', 'app/travel/[slug]/page.tsx']) assert.match(web(file), /data-action-bar/, file);
    // Nia is an icon inside the top bar. Only its opened panel is fixed, so no button can cover a pinned bar.
    assert.deepEqual(readdirSync(path(WEB, 'components/nia')).filter((name) => /launcher/i.test(name)), []);
    const nia = web('components/nia/NiaHost.tsx');
    assert.equal(nia.match(/\bfixed\b/g)?.length, 1);
    assert.match(nia, /\{open && \(\s*<div [^>]*className="nia-panel fixed /);
    assert.doesNotMatch(nia.slice(nia.indexOf('export function NiaButton')), /\b(fixed|absolute|sticky)\b/);
    // The owner's choice for now: the icon does nothing when pressed, so it is drawn as a picture, never a button.
    assert.match(nia, /const NIA_OPENS: boolean = false;/);
    assert.match(nia, /if \(!NIA_OPENS\) return <span aria-hidden [^>]*pointer-events-none/);
  });

  test('Create New: Community asks the team, Group goes to choosing a community for it', () => {
    const create = web('app/account/host/new/page.tsx');
    assert.match(create, /communities\/new'/);
    assert.match(create, /communities\/new\?kind=group'/);
    const choose = web('app/experiences/communities/new/page.tsx');
    assert.match(choose, /kind !== 'group'\) redirect\('\/experiences\/suggest'\)/);
    assert.match(choose, /<ChooseCommunityScreen/);
    assert.match(web('components/xp/Directory.tsx'), /createGroup \? `\$\{c\.href\}\/group\/new`/);
  });

  test('chat pages replace Loading with the reason, and stop asking after a refusal', () => {
    for (const file of ['app/account/chats/[id]/page.tsx', 'app/account/messages/[id]/page.tsx']) {
      assert.match(web(file), /<ChatUnavailable /, file);
      assert.match(web(file), /if \(live( \|\| !id)? \|\| refused\) return;/, file);
    }
  });
});
