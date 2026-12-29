import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ACTIVITY_REVIEW_SUMMARY, LARGE_ACTIVITY, LEGAL_DRAFTS, isAdultsOnlyCategory } from '@enhakkore/shared';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';

/**
 * One policy for every way of publishing an activity: anyone publishes straight
 * away, whatever the price, size or category. The team is told what to look at
 * and moderates what is live. Also the words that describe it, and the browser permissions that the ticket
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
const yearsAgo = (years: number) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - years, d.getUTCMonth(), 1); return d; };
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

    test('a paid, large or marked one is live at once too, and the team is told what to look at', async () => {
      const m = await api.register('pubbig');
      const marked = await prisma.category.create({ data: { kind: 'ACTIVITY', slug: `marked-${stamp}-${(n += 1)}`, name: 'Marked kind', status: 'PUBLISHED', requiresReview: true } });
      const all = { paid: true, price: 1_500_000, capacity: 5000, categoryId: marked.id };
      for (const [over, why] of [[{ paid: true, price: 1_500_000 }, /it is paid/], [{ capacity: LARGE_ACTIVITY + 1 }, /more than 50 places/], [{ categoryId: marked.id }, /watches this kind/], [all, /it is paid, and it has more than 50 places, and the team watches/]] as const) {
        const r = await send(way, m.token, over);
        assert.deepEqual([r.status, r.body.status], [201, 'PUBLISHED'], JSON.stringify(r.body));
        assert.match(r.body.message, /^Published/);
        assert.ok(await isPublic(r.body.slug));
        const row = await prisma.activity.findUniqueOrThrow({ where: { id: r.body.id } });
        assert.ok(row.publishedAt);
        assert.equal(row.reviewLevel, 'ENHANCED', 'the team can filter for it');
        assert.equal(row.price, 'paid' in over ? 1_500_000 : null);
        assert.match((await prisma.notification.findFirstOrThrow({ where: { link: `/admin/r/activities/${row.id}` } })).body ?? '', why);
      }
    });

    test('a paid one needs its price, so it is never listed as free', async () => {
      const m = await api.register('pubprice');
      const r = await send(way, m.token, { paid: true });
      assert.equal(r.status, 422);
      assert.ok(r.body.error.fields.price);
    });

    test('an event category is sent to the event form, so its checks are never skipped', async () => {
      const m = await api.register('pubevcat');
      for (const c of await prisma.category.findMany({ where: { kind: 'EVENT', status: 'PUBLISHED', hostable: true }, take: 5 })) {
        const r = await send(way, m.token, { categoryId: c.id });
        assert.deepEqual([r.status, r.body.error.code], [422, 'use_event_form'], `${c.slug}: ${JSON.stringify(r.body)}`);
        assert.match(r.body.error.message, /event form/);
      }
    });

    test('a category closed for hosting is refused', async () => {
      const m = await api.register('pubclosed');
      const closed = await prisma.category.create({ data: { kind: 'ACTIVITY', slug: `closed-${stamp}-${(n += 1)}`, name: 'Closed kind', status: 'PUBLISHED', hostable: false } });
      assert.equal((await send(way, m.token, { categoryId: closed.id })).status, 422);
      assert.equal((await send(way, m.token, { categoryId: 'no-such-category' })).status, 400);
    });

    test('parties and nights out, whatever the category is called, need an adult host with a date of birth and are marked 18+', async () => {
      const adultOnly = (await prisma.category.findMany({ where: { kind: 'ACTIVITY', status: 'PUBLISHED', hostable: true } })).filter(isAdultsOnlyCategory);
      for (const slug of ['nightlife', 'house-parties', 'pool-parties', 'club-nights', 'lounges']) assert.ok(adultOnly.some((c) => c.slug === slug), slug);
      const teen = await api.register('pubteen');
      const adult = await api.register('pubadult');
      const unknown = await api.register('pubnodob');
      await prisma.user.update({ where: { id: teen.id }, data: { dateOfBirth: yearsAgo(17) } });
      await prisma.user.update({ where: { id: unknown.id }, data: { dateOfBirth: null } });
      for (const c of adultOnly) {
        assert.equal((await send(way, teen.token, { categoryId: c.id })).status, 403, c.slug);
        const none = await send(way, unknown.token, { categoryId: c.id });
        assert.equal(none.status, 403, c.slug);
        assert.match(none.body.error.message, /Add your date of birth/);
        const r = await send(way, adult.token, { categoryId: c.id, ageRestriction: '16+' });
        assert.deepEqual([r.status, r.body.status], [201, 'PUBLISHED'], JSON.stringify(r.body));
        assert.match((await prisma.activity.findUniqueOrThrow({ where: { id: r.body.id } })).eligibility ?? '', /Age: 18\+/, c.slug);
      }
      const stricter = await send(way, adult.token, { categoryId: adultOnly[0]!.id, ageRestriction: '21+ only' });
      assert.match((await prisma.activity.findUniqueOrThrow({ where: { id: stricter.body.id } })).eligibility ?? '', /Age: 21\+ only/, 'a stricter limit is kept');
    });

    test('other sections keep no age limit and need no date of birth', async () => {
      const m = await api.register('pubanyage');
      await prisma.user.update({ where: { id: m.id }, data: { dateOfBirth: null } });
      for (const c of await prisma.category.findMany({ where: { kind: 'ACTIVITY', status: 'PUBLISHED', slug: { in: ['basketball', 'brunches', 'game-nights', 'social-meetups', 'concerts'] } } })) {
        const r = await send(way, m.token, { categoryId: c.id });
        assert.equal(r.body.status, 'PUBLISHED', `${c.slug}: ${JSON.stringify(r.body)}`);
        assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: r.body.id } })).eligibility, null);
      }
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

  test('a live activity can grow to any size, stays live, and the team is told once', async () => {
    const m = await api.register('pubgrow');
    const a = (await send('/host/activities', m.token, { capacity: 10 })).body;
    for (const capacity of [LARGE_ACTIVITY, LARGE_ACTIVITY + 1, 5000]) {
      const r = await grow(m.token, a.id, capacity);
      assert.deepEqual([r.status, r.body.status], [200, 'PUBLISHED'], JSON.stringify(r.body));
    }
    const row = await prisma.activity.findUniqueOrThrow({ where: { id: a.id } });
    assert.deepEqual([row.status, row.capacity, row.reviewLevel], ['PUBLISHED', 5000, 'ENHANCED']);
    assert.ok(await isPublic(row.slug));
    const alerts = await prisma.notification.findMany({ where: { link: `/admin/r/activities/${a.id}`, title: { startsWith: 'Activity now has' } } });
    assert.ok(alerts.length > 0);
    assert.deepEqual([...new Set(alerts.map((x) => x.title))].length, 1, 'only when it passes the size');
  });

  test('a paid, large draft goes live when its host publishes it', async () => {
    const m = await api.register('pubdraft');
    const a = (await send('/host/activities', m.token, { capacity: 10, paid: true, price: 900_000, publish: false })).body;
    assert.equal(a.status, 'DRAFT');
    assert.equal(await isPublic(a.slug), false);
    assert.equal((await grow(m.token, a.id, 400)).status, 200);
    const r = await api.request('POST', `/host/activities/${a.id}/status`, { token: m.token, body: { action: 'publish' } });
    assert.equal(r.body.status, 'PUBLISHED', JSON.stringify(r.body));
    assert.ok(await isPublic(a.slug));
  });

  test('a small draft goes live when it is published', async () => {
    const m = await api.register('pubdraft2');
    const a = (await send('/host/activities', m.token, { capacity: 10, publish: false })).body;
    const r = await api.request('POST', `/host/activities/${a.id}/status`, { token: m.token, body: { action: 'publish' } });
    assert.equal(r.body.status, 'PUBLISHED', JSON.stringify(r.body));
  });
});

describe('moderation works on what is live', () => {
  test('the team can suspend, restore and remove a live paid activity, and its host cannot put a suspended one back', async () => {
    const owner = await api.login(ACCOUNTS.admin);
    const m = await api.register('pubmod');
    const a = (await send('/host/activities', m.token, { paid: true, price: 700_000, capacity: 300 })).body;
    const decide = (action: string) => api.request('POST', `/cc/moderation/listings/activity/${a.id}`, { token: owner, body: { action, note: 'Looking into a report.' } });
    assert.equal((await decide('suspend')).status, 200);
    assert.equal(await isPublic(a.slug), false, 'hidden at once');
    for (const action of ['publish', 'resume', 'unpublish']) {
      assert.equal((await api.request('POST', `/host/activities/${a.id}/status`, { token: m.token, body: { action } })).status, 422, action);
    }
    const edit = await api.request('PATCH', `/host/activities/${a.id}`, { token: m.token, body: { capacity: 900 } });
    assert.deepEqual([edit.status, edit.body.error.code], [409, 'activity_stopped']);
    assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: a.id } })).capacity, 300);
    assert.equal((await decide('restore')).status, 200);
    assert.ok(await isPublic(a.slug));
    assert.equal((await decide('remove')).status, 200);
    assert.equal(await isPublic(a.slug), false);
  });

  test('the team can list the activities to look at', async () => {
    const owner = await api.login(ACCOUNTS.admin);
    const r = await api.request('GET', '/cc/r/activities?reviewLevel=ENHANCED&pageSize=5', { token: owner });
    assert.equal(r.status, 200);
    const rows = r.body.items ?? r.body.rows;
    assert.ok(rows.length > 0);
    for (const row of rows) assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: row.id } })).reviewLevel, 'ENHANCED');
  });
});

describe('what the pages say', () => {
  const read = (file: string) => readFileSync(path(__dirname, '../../..', file), 'utf8');

  test('no text says that an activity waits for the team', () => {
    const files = ['apps/web/src/app/experiences/publish/page.tsx', 'apps/web/src/app/activities/host/page.tsx', 'apps/web/src/app/faq/page.tsx', 'apps/web/src/components/public/HostHub.tsx', 'apps/web/src/components/public/PublishActivityForm.tsx', 'apps/web/src/components/host/ActivityWizard.tsx', 'docs/ADMIN-MANUAL.md', 'docs/HANDOVER.md'];
    for (const text of [...files.map(read), ...Object.values(LEGAL_DRAFTS), ACTIVITY_REVIEW_SUMMARY]) {
      assert.doesNotMatch(text, /Every submission is reviewed|every activity .*reviewed before|(are|is) (still )?reviewed before|Submit for review|Nothing is published until|activities[^.]{0,60}(checked|reviewed) (by the (Enhakkore )?team )?(first|before)|team checks (paid|large|what)|Above 50/i);
    }
    assert.match(LEGAL_DRAFTS.activityRules, /every activity goes live straight away, whatever its price, size or category/);
    assert.match(ACTIVITY_REVIEW_SUMMARY, /as soon as you publish it/);
    const faq = (lang: string) => JSON.parse(read(`apps/native/src/core/i18n/locales/areas/account.${lang}.json`));
    assert.match(JSON.stringify(faq('en')), /Activities go live straight away\./);
    assert.match(JSON.stringify(faq('sw')), /Shughuli huonekana mara moja\./);
  });

  test('the site may ask for the camera and the microphone, and embedded pages may not', () => {
    const policy = read('apps/web/next.config.ts').match(/'Permissions-Policy', value: '([^']+)'/)![1]!;
    assert.ok(policy.includes('camera=(self)') && policy.includes('microphone=(self)'), policy);
    for (const off of ['payment=()', 'usb=()']) assert.ok(policy.includes(off), policy);
  });
});
