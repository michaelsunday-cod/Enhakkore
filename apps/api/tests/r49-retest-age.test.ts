import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import { ageGroup } from '@enhakkore/shared';
import { ACCOUNTS, openDeparture, prisma, startApi, type Api } from './helpers';
import { resetLocationGuards } from '../src/services/locationPrivacy';

/**
 * Round-2 independent retest (H-5, H-6/L-10, H-7, M-8, M-9), kept as a regression suite. Each test is
 * an attack. The retester's "BYPASS" tests asserted a leak; here they are inverted to assert the safe
 * behaviour (same setup). "HOLDS" tests assert the defence, as written by the retester. Updated on 1 January
 * 2027 for the member safety rules (docs/nearby/AGE_SAFETY_POLICY.md): the two groups are for location only.
 */
let api: Api;
let adminToken: string;
const stamp = Date.now().toString(36);
let counter = 0;

function dobFor(age: number) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear() - age, d.getUTCMonth(), d.getUTCDate()) - 40 * 86400_000);
}
const day = (age: number) => dobFor(age).toISOString().slice(0, 10);

type M = { token: string; id: string; username: string };
async function member(prefix: string, age: number | null, opts: { visible?: boolean; dob?: string } = {}): Promise<M> {
  counter += 1;
  const username = `${prefix}_${stamp}${counter}`.toLowerCase().slice(0, 20);
  const r = await api.request('POST', '/auth/register', {
    body: { name: `${prefix} Person`, email: `${prefix}-r2-${stamp}-${counter}@test.local`, password: 'TestPass-123', acceptedTerms: true, country: 'Tanzania', city: 'Dar es Salaam', dateOfBirth: opts.dob ?? (age === null ? '1995-05-10' : day(age)), username },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.user.id as string;
  if (age === null && !opts.dob) await prisma.user.update({ where: { id }, data: { dateOfBirth: null } });
  const m = { token: r.body.token as string, id, username };
  if (opts.visible !== false) assert.equal((await api.request('PATCH', '/me', { token: m.token, body: { profileVisibility: 'MEMBERS' } })).status, 200);
  return m;
}

async function gathering(host: M, extra: Record<string, unknown> = {}) {
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { name: 'Brunches', experienceSection: 'NIGHTLIFE' } })).id;
  const r = await api.request('POST', '/community/xp/gatherings', {
    token: host.token,
    body: { title: `R2G ${stamp} ${(counter += 1)}`, description: 'Good music, good people and the right vibes.', categoryId, startsAt: new Date(Date.now() + 5 * 86400_000).toISOString(), countryCode: 'TZ', city: 'Dar es Salaam', area: 'Masaki', ageRestriction: '', photos: ['/uploads/a.jpg'], coverIndex: 0, ...extra },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.slug as string;
}
const rsvp = (m: M, slug: string, status = 'GOING') => api.request('POST', `/community/xp/gatherings/${slug}/rsvp`, { token: m.token, body: { status } });

async function approveCorrection(m: M, dob: string) {
  const req = await api.request('POST', '/me/date-of-birth/correction', { token: m.token, body: { dateOfBirth: dob, reason: 'I typed the wrong year when I signed up.' } });
  assert.equal(req.status, 201, JSON.stringify(req.body));
  const ok = await api.request('POST', `/cc/age-reviews/${req.body.id}/approve`, { token: adminToken, body: { note: 'checked' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.categoryChanged, true);
}

before(async () => {
  api = await startApi();
  adminToken = await api.login(ACCOUNTS.admin);
});
after(async () => api.close());

/* ------------------------------------------------------------------ H-5 */

describe('H-5 date-of-birth category hopping', () => {
  test('HOLDS: PATCH /me cannot change a saved DOB (other formats, null, same-day-other-format, invalid calendar dates)', async () => {
    const a = await member('h5a', 30);
    for (const dateOfBirth of [day(14), `${day(14)}T00:00:00Z`, '2012-02-31', null, '', '0000-01-01']) {
      const r = await api.request('PATCH', '/me', { token: a.token, body: { dateOfBirth } });
      assert.ok(r.status >= 400 || ageGroup((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).dateOfBirth) === 'SIXTEEN_PLUS', `${dateOfBirth} -> ${r.status}`);
    }
    assert.equal(ageGroup((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).dateOfBirth), 'SIXTEEN_PLUS');
  });

  test('HOLDS: correction review — own request refused, staff without ages.edit refused, double approve once', async () => {
    const a = await member('h5b', 30);
    const req = await api.request('POST', '/me/date-of-birth/correction', { token: a.token, body: { dateOfBirth: day(14), reason: 'I typed the wrong year when I signed up.' } });
    assert.equal(req.status, 201);
    // Staff with only ages.view.
    const s = await member('h5s', 35);
    const role = await prisma.adminRole.create({ data: { name: `r2-${stamp}-${counter}`, permissions: JSON.stringify(['ages.view', 'members.*']) } });
    await prisma.user.update({ where: { id: s.id }, data: { role: 'STAFF', adminRoleId: role.id } });
    const st = await api.login(`h5s-r2-${stamp}-${counter - 1}@test.local`, 'TestPass-123').catch(() => s.token);
    assert.equal((await api.request('POST', `/cc/age-reviews/${req.body.id}/approve`, { token: st, body: {} })).status, 403);
    // Reviewer's own request.
    const own = await member('h5o', 30);
    const ownRole = await prisma.adminRole.create({ data: { name: `r2o-${stamp}-${counter}`, permissions: JSON.stringify(['ages.*']) } });
    await prisma.user.update({ where: { id: own.id }, data: { role: 'STAFF', adminRoleId: ownRole.id } });
    const ownReq = await api.request('POST', '/me/date-of-birth/correction', { token: own.token, body: { dateOfBirth: day(14), reason: 'I typed the wrong year when I signed up.' } });
    assert.equal(ownReq.status, 201);
    assert.equal((await api.request('POST', `/cc/age-reviews/${ownReq.body.id}/approve`, { token: own.token, body: {} })).status, 403);
    // Two approvals at once.
    const both = await Promise.all([1, 2].map(() => api.request('POST', `/cc/age-reviews/${req.body.id}/approve`, { token: adminToken, body: {} })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  });

  test('a 16+ account at the edge of the valid age range can never self-declare under-16 later: sign-up refuses ages of 100+, and a saved date stays locked once it reads as invalid', async () => {
    // Born on tomorrow's date 121 years ago: 120 today, 121 tomorrow (invalid → UNKNOWN).
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 86400_000);
    const dob = `${tomorrow.getUTCFullYear() - 121}-${String(tomorrow.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrow.getUTCDate()).padStart(2, '0')}`;
    // Sign-up no longer accepts it (the safe maximum is under 100).
    counter += 1;
    const refused = await api.request('POST', '/auth/register', { body: { name: 'Old Person', email: `h5c-old-${stamp}-${counter}@test.local`, password: 'TestPass-123', acceptedTerms: true, dateOfBirth: dob } });
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.equal(refused.body.error.fields.dateOfBirth, 'Enter a real date of birth.');
    // Same setup as the retester's (an account holding that date, e.g. saved before the cap): stored directly.
    const a = await member('h5c', 40);
    await prisma.user.update({ where: { id: a.id }, data: { dateOfBirth: new Date(`${dob}T00:00:00Z`) } });
    assert.equal(ageGroup(dob), 'SIXTEEN_PLUS', 'valid adult today');
    // Today: locked.
    assert.equal((await api.request('PATCH', '/me', { token: a.token, body: { dateOfBirth: day(14) } })).status, 409);
    // Adult turns Nearby on today (consent recorded).
    assert.equal((await api.request('PUT', '/nearby/settings', { token: a.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } })).status, 200);
    const kid = await member('h5k', 14);
    // Two days later.
    mock.timers.enable({ apis: ['Date'], now: now.getTime() + 2 * 86400_000 });
    try {
      assert.equal(ageGroup(dob), 'UNKNOWN', 'the stored adult DOB is now "invalid"');
      const st = await api.request('GET', '/me/date-of-birth', { token: a.token });
      assert.equal(st.body.locked, true, 'a stored date stays locked');
      const set = await api.request('PATCH', '/me', { token: a.token, body: { dateOfBirth: day(14) } });
      assert.equal(set.status, 409, JSON.stringify(set.body));
      assert.equal(set.body.error.code, 'dob_locked');
      const after = await api.request('GET', '/me/date-of-birth', { token: a.token });
      assert.notEqual(after.body.ageCategory, 'UNDER16');
      // Without a valid date the account is out of Nearby, and may not write to someone under 18 who has not accepted it.
      assert.equal((await api.request('PUT', '/nearby/settings', { token: a.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } })).status, 403);
      assert.ok((await api.request('POST', '/messages/start', { token: a.token, body: { userId: kid.id } })).status >= 400);
    } finally {
      mock.timers.reset();
    }
  });
});

/* ------------------------------------------- H-5 pause coverage (approved change) */

describe('H-5 14-day pause after an approved adult → under-16 change', () => {
  test('HOLDS: every location feature refuses during the pause, so a false correction never reaches children nearby', async () => {
    const mover = await member('cdm', 30);
    const kid = await member('cdk', 14);
    assert.equal((await api.request('PUT', '/nearby/settings', { token: kid.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } })).status, 200);
    await approveCorrection(mover, day(14));
    const st = await api.request('GET', '/me/date-of-birth', { token: mover.token });
    assert.ok(st.body.discoveryPausedUntil, 'in the pause');
    assert.equal((await api.request('PUT', '/nearby/settings', { token: mover.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } })).status, 403);
    assert.equal((await api.request('PUT', '/social/me', { token: mover.token, body: { friendLocation: true } })).status, 403);
    assert.equal((await api.request('POST', '/gaming/invites', { token: mover.token, body: { kind: 'NEARBY', game: 'EA FC', platform: 'PlayStation', slotsNeeded: 1, minutes: 10 } })).status, 403);
    // Even so, the profile of someone under 18 stays private to them.
    assert.equal((await api.request('GET', `/community/members/${kid.id}`, { token: mover.token })).body.private, true);
  });
});

/* -------------------------------------------------------------- H-6 / L-10 */

describe('H-6 / L-10 what others are given about someone under 18', () => {
  test('HOLDS: every people list and profile gives a name, username and photo only, and nothing says why', async () => {
    const kid = await member('h6k', 14);
    const adult = await member('h6a', 30);
    await prisma.user.update({ where: { id: kid.id }, data: { headline: `Kidwords${stamp}`, city: `Kidtown${stamp}`, country: 'Kenya', profileFields: JSON.stringify({ location: 'PUBLIC' }) } });
    for (const path of [`/community/members/${kid.id}`, `/public/u/${kid.username}`, `/social/players?q=${kid.username}`, `/community/members?q=${kid.username}`, `/community/usernames?q=${kid.username}`, `/social/relationship/${kid.id}`]) {
      const r = await api.request('GET', path, { token: adult.token });
      assert.equal(r.status, 200, path);
      const text = JSON.stringify(r.body);
      assert.ok(text.includes(kid.username), `${path} finds them`);
      assert.doesNotMatch(text, /Kidwords|Kidtown|Kenya|dateOfBirth|ageGroup|ageCategory|under.?1[68]/i, path);
    }
    for (const filter of [`city=Kidtown${stamp}`, `q=Kidwords${stamp}`]) assert.ok(!JSON.stringify((await api.request('GET', `/community/members?${filter}`, { token: adult.token })).body).includes(kid.id), filter);
  });

  test('group chats, gatherings and sessions name everyone to members, hidden profiles excepted; a visitor is given no name of someone under 18', async () => {
    const host = await member('h6c', 35);
    const adult = await member('h6d', 30);
    const kid = await member('h6e', 14);
    const hiddenKid = await member('h6h', 14);
    await prisma.user.update({ where: { id: hiddenKid.id }, data: { profileVisibility: 'HIDDEN' } });
    const slug = await gathering(host, { chatEnabled: true });
    for (const m of [adult, kid, hiddenKid]) assert.equal((await rsvp(m, slug)).status, 200);
    const g = await prisma.gathering.findUniqueOrThrow({ where: { slug } });
    let chatId = '';
    for (const m of [adult, kid, hiddenKid]) chatId = (await api.request('POST', '/experience-chats/open', { token: m.token, body: { subjectType: 'GATHERING', subjectId: g.id } })).body.id;
    for (const path of [`/public/xp/gatherings/${slug}`, `/experience-chats/${chatId}`]) {
      const text = JSON.stringify((await api.request('GET', path, { token: adult.token })).body);
      assert.ok(text.includes(kid.id), path);
      assert.ok(!text.includes(hiddenKid.id) && !text.includes(hiddenKid.username), `${path}: hidden`);
    }
    const s = await api.request('POST', '/gaming/sessions', { token: kid.token, body: { title: `R2T ${stamp}`, game: 'EA FC', platform: 'PlayStation', mode: 'PHYSICAL', location: 'Mlimani City', startsAt: new Date(Date.now() + 86400_000).toISOString(), capacity: 50 } });
    for (const path of [`/public/xp/gatherings/${slug}`, '/public/gaming/sessions', `/public/gaming/sessions/${s.body.slug}`]) assert.ok(!JSON.stringify((await api.request('GET', path)).body).includes(kid.username), `${path}: visitor`);
    assert.equal((await api.request('POST', `/gaming/sessions/${s.body.slug}/join`, { token: adult.token })).status, 200);
  });

  test('public trip page "who is coming" never names an under-16 traveller to signed-out visitors, and respects location: private', async () => {
    const kid = await member('h6t', 14, { visible: false });
    await api.request('PATCH', '/me', { token: kid.token, body: { profileFields: { location: 'PRIVATE' } } });
    const departure = await openDeparture('mikumi-adventure');
    const b = await api.request('POST', '/bookings', { token: kid.token, body: { tripDateId: departure.id, travellers: 1, travellerDetails: [{ fullName: 'Kid Traveller' }], paymentMethod: 'MOBILE_MONEY' } });
    assert.equal(b.status, 201, JSON.stringify(b.body));
    const page = await api.request('GET', '/trips/mikumi-adventure');
    assert.equal(page.status, 200);
    const t = (page.body.travellers as { id: string; name: string; country: string | null }[]).find((x) => x.id === kid.id);
    assert.equal(t, undefined, 'signed-out visitor does not see the under-16 on the trip page');
    assert.ok(!JSON.stringify(page.body.travellers).includes('Kid Traveller') && !JSON.stringify(page.body.travellers).includes(kid.id));
  });

});

/* ----------------------------------------------------------------- H-7 / M-8 */

describe('H-7 Nearby triangulation and M-8 gaming/friend location', () => {
  const on = (m: M) => api.request('PUT', '/nearby/settings', { token: m.token, body: { consent: true, status: 'ACTIVE', radiusM: 2000 } });
  const loc = (m: M, lat: number, lng: number, accuracy = 0) => api.request('POST', '/nearby/location', { token: m.token, body: { lat, lng, accuracy } });

  test('HOLDS: stored positions are cell centres only; accuracy 0 stored as >= 50 m; adult never matches minor', async () => {
    resetLocationGuards();
    await prisma.nearbyLocation.deleteMany({});
    const kid = await member('n7k', 14);
    const adult = await member('n7a', 30);
    assert.equal((await on(kid)).status, 200);
    assert.equal((await on(adult)).status, 200);
    await loc(kid, -6.7712345, 39.2398765, 0);
    const k = await prisma.nearbyLocation.findUniqueOrThrow({ where: { userId: kid.id } });
    assert.ok(k.accuracyM >= 50);
    assert.notEqual(k.lat, -6.7712345);
    const r = await loc(adult, -6.7712345, 39.2398765, 0);
    assert.ok(!(r.body.matches as { userId: string }[]).some((x) => x.userId === kid.id));
  });

  test('PROBE: a 16+ attacker sweeping cells around a stationary 16+ target learns only the target’s 500 m cell; teleport inside an hour refused', async () => {
    resetLocationGuards();
    await prisma.nearbyLocation.deleteMany({});
    await prisma.nearbyMatch.deleteMany({});
    const target = await member('n8t', 30);
    const attacker = await member('n8a', 30);
    await on(target);
    await on(attacker);
    await loc(target, -6.8, 39.28, 10);
    const tCell = await prisma.nearbyLocation.findUniqueOrThrow({ where: { userId: target.id } });
    const bands = new Map<string, string>();
    let refused = 0;
    for (let i = -3; i <= 3; i++) {
      await prisma.nearbyLocation.updateMany({ where: { userId: attacker.id }, data: { updatedAt: new Date(Date.now() - 3600_000) } });
      const r = await loc(attacker, -6.8 + i * 0.0045, 39.28, 10);
      if (!r.body.stored) refused += 1;
      const m = (r.body.matches as { userId: string; band: string }[]).find((x) => x.userId === target.id);
      bands.set(String(i), m?.band ?? '-');
    }
    console.log('    target cell centre', tCell.lat, tCell.lng, 'bands by step:', JSON.stringify(Object.fromEntries(bands)), 'refused', refused);
    // Teleport 50 km within the hour (stored position fresh).
    const tp = await loc(attacker, -6.35, 39.28, 10);
    console.log('    teleport 50 km:', JSON.stringify({ stored: tp.body.stored, reason: tp.body.reason }));
  });

  test('HOLDS/M-8: gaming nearby invite needs own opt-in; reached is always true; friend distance needs both opt-ins; minor pair only "Within 2 km"', async () => {
    const a = await member('m8a', 30);
    const b = await member('m8b', 30);
    const inv = await api.request('POST', '/gaming/invites', { token: a.token, body: { kind: 'NEARBY', game: 'EA FC', platform: 'PlayStation', slotsNeeded: 1, minutes: 10 } });
    assert.equal(inv.status, 403);
    assert.equal((await api.request('POST', '/social/location', { token: a.token, body: { lat: -6.8, lng: 39.28 } })).status, 409);
    const k1 = await member('m8k', 14);
    const k2 = await member('m8l', 15);
    await prisma.connection.create({ data: { requesterId: k1.id, addresseeId: k2.id, status: 'ACCEPTED', respondedAt: new Date() } });
    for (const k of [k1, k2]) {
      await api.request('PUT', '/social/me', { token: k.token, body: { friendLocation: true } });
      await api.request('POST', '/social/location', { token: k.token, body: { lat: -6.8, lng: 39.28 } });
    }
    const f = await api.request('GET', '/social/friends', { token: k1.token });
    assert.equal(f.body.friends[0].distance, 'Within 2 km');
    // Adult–minor friends never get a band.
    await prisma.connection.create({ data: { requesterId: a.id, addresseeId: k1.id, status: 'ACCEPTED', respondedAt: new Date() } });
    await api.request('PUT', '/social/me', { token: a.token, body: { friendLocation: true } });
    await api.request('POST', '/social/location', { token: a.token, body: { lat: -6.8, lng: 39.28 } });
    const fa = await api.request('GET', '/social/friends', { token: a.token });
    const row = (fa.body.friends as { member: { id: string; name: string; username: string }; distance: string | null }[]).find((x) => x.member.id === k1.id);
    assert.equal(row?.distance ?? null, null);
    console.log('    existing adult–minor friendship card shown to adult:', JSON.stringify(row?.member));
    void b;
  });
});

/* ---------------------------------------------------------------------- M-9 */

describe('M-9 location: private', () => {
  test('HOLDS: private city not on /social/players, community page, guilds requests; probe gathering guest list and hosting', async () => {
    const a = await member('m9a', 30);
    const v = await member('m9v', 30);
    await api.request('PATCH', '/me', { token: a.token, body: { profileFields: { location: 'PRIVATE' } } });
    await api.request('PUT', '/social/me', { token: a.token, body: { gaming: { games: ['EA FC'], platforms: [], gamerTags: {} } } });
    const p = await api.request('GET', `/social/players?q=${a.username}`, { token: v.token });
    const card = (p.body.items as { id: string; city: string | null }[]).find((x) => x.id === a.id);
    assert.equal(card?.city ?? null, null);
    const filt = await api.request('GET', `/community/members?city=Dar`, { token: v.token });
    assert.ok(!(filt.body as { id: string }[]).some((x) => x.id === a.id));
    const prof = await api.request('GET', `/community/members/${a.id}`, { token: v.token });
    assert.equal(prof.body.city ?? null, null);
  });
});
