import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ACTIVITY_REVIEW_SUMMARY, LARGE_ACTIVITY, LEGAL_DRAFTS } from '@enhakkore/shared';
import { prisma, startApi, type Api } from './helpers';

/**
 * One policy for every way of publishing an activity: members publish straight
 * away, and only paid, large or marked kinds are checked by the team first.
 * Also the words that describe it, and the browser permissions that the ticket
 * scanner and voice notes need.
 */
const stamp = Date.now().toString(36);
let api: Api;
let n = 0;
let country: string;
let sport: { id: string; slug: string };
before(async () => {
  api = await startApi();
  country = (await prisma.country.findFirstOrThrow({ where: { code: 'TZ' } })).id;
  sport = await prisma.category.findUniqueOrThrow({ where: { kind_slug: { kind: 'ACTIVITY', slug: 'basketball' } } });
});
after(async () => { await api.close(); });

type Way = '/community/activities/submit' | '/host/activities';
const WAYS: Way[] = ['/community/activities/submit', '/host/activities'];
const startsAt = new Date(Date.now() + 20 * 86_400_000).toISOString();
const listing = (over: Record<string, unknown> = {}) => ({
  title: `Sample games ${stamp} ${(n += 1)}`, description: 'Friendly games for all levels at a public court.', categoryId: sport.id, countryId: country,
  meetingPoint: 'Public court', startsAt, organiserPhone: '+255 700 000 009', acceptedRules: true, publish: true, ...over,
});
const send = (way: Way, token: string, over: Record<string, unknown> = {}) => api.request('POST', way, { token, body: listing(over) });
const isPublic = async (slug: string) => (await api.request('GET', `/public/activities/${slug}`)).status === 200;

for (const way of WAYS) {
  describe(`publishing with ${way}`, () => {
    test('a small free activity is live at once, listed, and the team is told', async () => {
      const m = await api.register('pubsmall');
      const r = await send(way, m.token, { capacity: LARGE_ACTIVITY });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.status, 'PUBLISHED');
      assert.match(r.body.message, /^Published/);
      assert.ok(await isPublic(r.body.slug));
      const row = await prisma.activity.findUniqueOrThrow({ where: { id: r.body.id } });
      assert.ok(row.publishedAt);
      assert.equal(row.reviewNotes, null);
      assert.ok(await prisma.notification.count({ where: { type: 'HOSTED_ACTIVITY', link: `/admin/r/activities/${row.id}` } }) > 0, 'staff can look at it');
    });

    test('a paid or large one waits for the team', async () => {
      const m = await api.register('pubbig');
      for (const over of [{ paid: true }, { capacity: LARGE_ACTIVITY + 1 }]) {
        const r = await send(way, m.token, over);
        assert.equal(r.body.status, 'PENDING_REVIEW', JSON.stringify(r.body));
        assert.equal(await isPublic(r.body.slug), false);
      }
    });

    test('a category the team marked for checks is checked', async () => {
      const m = await api.register('pubmark');
      const marked = await prisma.category.create({ data: { kind: 'ACTIVITY', slug: `marked-${stamp}-${(n += 1)}`, name: 'Marked kind', status: 'PUBLISHED', requiresReview: true } });
      const r = await send(way, m.token, { categoryId: marked.id });
      assert.equal(r.body.status, 'PENDING_REVIEW', JSON.stringify(r.body));
      assert.equal(await isPublic(r.body.slug), false);
    });

    test('a category closed for hosting is refused', async () => {
      const m = await api.register('pubclosed');
      const closed = await prisma.category.create({ data: { kind: 'ACTIVITY', slug: `closed-${stamp}-${(n += 1)}`, name: 'Closed kind', status: 'PUBLISHED', hostable: false } });
      assert.equal((await send(way, m.token, { categoryId: closed.id })).status, 422);
      assert.equal((await send(way, m.token, { categoryId: 'no-such-category' })).status, 400);
    });

    test('nightlife is for adult hosts and always marked 18+', async () => {
      const night = await prisma.category.findFirstOrThrow({ where: { kind: 'ACTIVITY', slug: { in: ['parties', 'nightlife'] }, status: 'PUBLISHED' } });
      const teen = await api.register('pubteen');
      const birth = new Date(); birth.setUTCFullYear(birth.getUTCFullYear() - 17);
      await prisma.user.update({ where: { id: teen.id }, data: { dateOfBirth: birth } });
      assert.equal((await send(way, teen.token, { categoryId: night.id })).status, 403);
      const adult = await api.register('pubadult');
      const r = await send(way, adult.token, { categoryId: night.id });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.match((await prisma.activity.findUniqueOrThrow({ where: { id: r.body.id } })).eligibility ?? '', /18\+/);
    });

    test('a suspended or signed-out person cannot publish', async () => {
      const m = await api.register('pubsusp');
      await prisma.user.update({ where: { id: m.id }, data: { status: 'SUSPENDED' } });
      assert.ok([401, 403].includes((await send(way, m.token)).status));
      assert.equal((await api.request('POST', way, { body: listing() })).status, 401);
    });
  });
}

describe('publishing small and growing later', () => {
  const grow = (token: string, id: string, capacity: number) => api.request('PATCH', `/host/activities/${id}`, { token, body: { capacity } });

  test('a live activity cannot pass the size the team checks, and stays live as it was', async () => {
    const m = await api.register('pubgrow');
    const a = (await send('/host/activities', m.token, { capacity: 10 })).body;
    assert.equal((await grow(m.token, a.id, LARGE_ACTIVITY)).status, 200);
    const refused = await grow(m.token, a.id, LARGE_ACTIVITY + 1);
    assert.equal(refused.status, 422);
    assert.equal(refused.body.error.code, 'needs_team_check');
    const row = await prisma.activity.findUniqueOrThrow({ where: { id: a.id } });
    assert.deepEqual([row.status, row.capacity], ['PUBLISHED', LARGE_ACTIVITY]);
  });

  test('a draft may grow, and is then checked when it is published', async () => {
    const m = await api.register('pubdraft');
    const a = (await send('/host/activities', m.token, { capacity: 10, publish: false })).body;
    assert.equal((await grow(m.token, a.id, LARGE_ACTIVITY + 1)).status, 200);
    const r = await api.request('POST', `/host/activities/${a.id}/status`, { token: m.token, body: { action: 'publish' } });
    assert.equal(r.body.status, 'PENDING_REVIEW', JSON.stringify(r.body));
  });

  test('a small draft goes live when it is published', async () => {
    const m = await api.register('pubdraft2');
    const a = (await send('/host/activities', m.token, { capacity: 10, publish: false })).body;
    const r = await api.request('POST', `/host/activities/${a.id}/status`, { token: m.token, body: { action: 'publish' } });
    assert.equal(r.body.status, 'PUBLISHED', JSON.stringify(r.body));
  });
});

describe('what the pages say', () => {
  const read = (file: string) => readFileSync(path(__dirname, '../../..', file), 'utf8');

  test('no page says that every activity is reviewed before it is published', () => {
    const files = ['apps/web/src/app/experiences/publish/page.tsx', 'apps/web/src/components/public/HostHub.tsx', 'apps/web/src/components/public/PublishActivityForm.tsx', 'apps/native/src/core/i18n/locales/areas/account.en.json'];
    for (const text of [...files.map(read), ...Object.values(LEGAL_DRAFTS)]) {
      assert.doesNotMatch(text, /Every submission is reviewed|Everything sent with this form is reviewed|every activity .*reviewed before|are (still )?reviewed before they are published|Submit for review|Nothing is published until/i);
    }
    assert.match(LEGAL_DRAFTS.activityRules, /most go live straight away/);
    assert.ok(LEGAL_DRAFTS.activityRules.includes(`more than ${LARGE_ACTIVITY} people`));
    assert.match(ACTIVITY_REVIEW_SUMMARY, /straight away/);
  });

  test('the site may ask for the camera and the microphone, and embedded pages may not', () => {
    const policy = read('apps/web/next.config.ts').match(/'Permissions-Policy', value: '([^']+)'/)![1]!;
    assert.ok(policy.includes('camera=(self)') && policy.includes('microphone=(self)'), policy);
    for (const off of ['payment=()', 'usb=()']) assert.ok(policy.includes(off), policy);
  });
});
