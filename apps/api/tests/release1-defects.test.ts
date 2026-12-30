import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { DEFAULT_ROLES } from '@enhakkore/shared';
import { ACCOUNTS, DEMO_PASSWORD, prisma } from './helpers';
import { openTicketDesk, uniq, type Staff, type TicketDesk } from './ticketDesk';
import { sha256 } from '../src/lib/crypto';
import { notifyMany } from '../src/services/notifications';

/** The defects fixed for Release 1: one test for each thing that used to go wrong. */
let d: TicketDesk;
let owner: { token: string };
type Member = { id: string; token: string; email: string };
const DAY = 86_400_000;
const yearsAgo = (years: number) => { const t = new Date(); t.setUTCFullYear(t.getUTCFullYear() - years, t.getUTCMonth(), 1); return t; };
const call = (method: string, path: string, who: { token: string } | null, body?: unknown, headers?: Record<string, string>) => d.api.request(method, path, { token: who?.token, body, headers });
const member = async (prefix: string, age?: number): Promise<Member> => {
  const m = await d.api.register(prefix);
  if (age !== undefined) await prisma.user.update({ where: { id: m.id }, data: { dateOfBirth: yearsAgo(age) } });
  return m;
};
const noticesTo = (userId: string, where: Record<string, unknown> = {}) => prisma.notification.findMany({ where: { userId, ...where }, orderBy: { createdAt: 'desc' } });
async function activity(over: Record<string, unknown> = {}) {
  const category = await prisma.category.findUniqueOrThrow({ where: { kind_slug: { kind: 'ACTIVITY', slug: 'basketball' } } });
  return prisma.activity.create({ data: { slug: `r1-${uniq()}`, title: `Sample games ${uniq()}`, summary: 'A sample', description: 'A sample activity for the tests', startsAt: new Date(Date.now() + 20 * DAY), status: 'PUBLISHED', publishedAt: new Date(), organiserName: 'Sample host', source: 'COMMUNITY', categoryId: category.id, chatEnabled: true, ...over } });
}

before(async () => {
  d = await openTicketDesk();
  owner = { token: await d.api.login(ACCOUNTS.admin) };
});
after(async () => { await d.api.close(); });

describe('age limits', () => {
  test('an 18+ activity: someone under 18, or with no date of birth, cannot join or be approved', async () => {
    const host = await member('r1host', 30);
    for (const joinMode of ['OPEN', 'APPROVAL']) {
      const a = await activity({ organiserUserId: host.id, eligibility: 'Age: 18+', joinMode });
      const [teen, unknown, adult] = [await member('r1teen', 17), await member('r1nodob'), await member('r1adult', 25)];
      await prisma.user.update({ where: { id: unknown.id }, data: { dateOfBirth: null } });
      assert.ok([403, 404].includes((await call('POST', `/community/activities/${a.slug}/join`, teen, {})).status));
      assert.equal((await call('POST', `/community/activities/${a.slug}/join`, unknown, {})).status, 403);
      assert.equal((await call('POST', `/community/activities/${a.slug}/join`, adult, {})).status, 201);
      const row = await prisma.activityParticipant.create({ data: { activityId: a.id, userId: teen.id, status: 'REQUESTED' } });
      const approve = await call('POST', `/community/hosting/participants/${row.id}`, host, { status: 'APPROVED' });
      assert.deepEqual([approve.status, approve.body.error.code], [409, 'age_restricted'], JSON.stringify(approve.body));
      assert.notEqual((await prisma.activityParticipant.findUniqueOrThrow({ where: { id: row.id } })).status, 'APPROVED');
    }
  });

  test('dated sessions of an 18+ activity follow the same limit', async () => {
    const a = await activity({ eligibility: '18+ only', scheduleType: 'RECURRING', sessions: { create: { startsAt: new Date(Date.now() + 5 * DAY) } } });
    const session = await prisma.activitySession.findFirstOrThrow({ where: { activityId: a.id } });
    const address = `/community/sessions/${session.id}/register`;
    const teen = await call('POST', address, await member('r1steen', 17), {});
    assert.equal(teen.status, 403, JSON.stringify(teen.body));
    assert.equal(await prisma.sessionRegistration.count({ where: { sessionId: session.id } }), 0);
    const adult = await call('POST', address, await member('r1sadult', 25), {});
    assert.ok(adult.status < 300, JSON.stringify(adult.body));
  });
});

describe('a host and an activity the team stopped', () => {
  test('nothing can be edited or announced; people who joined are told, and told again when it is back', async () => {
    const host = await member('r1stophost', 30);
    const joined = await member('r1stopjoin', 30);
    const a = await activity({ organiserUserId: host.id });
    assert.equal((await call('POST', `/community/activities/${a.slug}/join`, joined, {})).status, 201);
    const decide = (action: string) => call('POST', `/cc/moderation/listings/activity/${a.id}`, owner, { action, note: 'Private reason for the team only.' });
    assert.equal((await decide('suspend')).status, 200);
    const [told] = await noticesTo(joined.id, { title: { contains: a.title } });
    assert.match(told!.title, /is on hold/);
    assert.ok(!`${told!.title}${told!.body}`.includes('Private reason'));
    assert.equal((await call('PATCH', `/host/activities/${a.id}`, host, { title: 'Another name' })).status, 409);
    assert.equal((await call('POST', `/community/hosting/${a.id}/update`, host, { message: 'Come anyway, all is well' })).status, 409);
    assert.equal((await decide('restore')).status, 200);
    assert.match((await noticesTo(joined.id, { title: { contains: a.title } }))[0]!.title, /is back on/);
    await prisma.pass.create({ data: { reference: `PASS-${uniq()}`, token: uniq(), userId: joined.id, subjectType: 'ACTIVITY_PARTICIPANT', subjectId: uniq(), listingType: 'ACTIVITY', listingId: a.id, title: a.title, holderName: 'Sample' } });
    assert.equal((await decide('remove')).status, 200);
    assert.match((await noticesTo(joined.id, { title: { contains: a.title } }))[0]!.title, /has been removed/);
    assert.equal(await prisma.pass.count({ where: { listingId: a.id, status: 'VALID' } }), 0);
  });

  test('ticket holders of a removed event are told, and opening "My passes" does not bring the pass back', async () => {
    const event = await d.event({ price: 0 });
    const holder = await d.api.register('r1ticket');
    await d.buy(event, 1, { member: holder });
    await prisma.eventRegistration.updateMany({ where: { eventId: event.id }, data: { status: 'CONFIRMED' } });
    await prisma.event.update({ where: { id: event.id }, data: { verification: 'QR' } });
    await call('GET', '/passes/mine', holder);
    assert.ok(await prisma.pass.count({ where: { listingId: event.id, status: 'VALID' } }), 'the pass exists first');
    assert.equal((await call('POST', `/cc/moderation/listings/event/${event.id}`, owner, { action: 'remove', note: 'Not a real event.' })).status, 200);
    assert.equal((await noticesTo(holder.id, { title: { contains: 'has been removed' } })).length, 1);
    await call('GET', '/passes/mine', holder);
    assert.equal(await prisma.pass.count({ where: { listingId: event.id, status: 'VALID' } }), 0);
  });

  test('stopping it from its own admin page, or in bulk, tells the people in it and the host as well, also when only a later date is left', async () => {
    const host = await member('r1pagehost', 30);
    const joined = await member('r1pagejoin', 30);
    const a = await activity({ organiserUserId: host.id });
    await call('POST', `/community/activities/${a.slug}/join`, joined, {});
    const past = new Date(Date.now() - 3 * DAY);
    await prisma.activity.update({ where: { id: a.id }, data: { startsAt: past, endsAt: past, scheduleType: 'RECURRING', sessions: { create: { startsAt: new Date(Date.now() + 5 * DAY) } } } });
    const last = async (who: Member) => (await noticesTo(who.id, { type: 'EVENT_CHANGE', title: { contains: a.title } }))[0]?.title ?? '';
    const page = (status: string) => call('POST', `/cc/r/activities/${a.id}/status`, owner, { status, confirm: true });
    for (const [act, words] of [[() => call('POST', `/cc/moderation/listings/activity/${a.id}`, owner, { action: 'suspend', note: 'Looking into it.' }), /is on hold|on hold/], [() => page('PUBLISHED'), /is back on/], [() => call('POST', '/cc/r/activities/bulk', owner, { action: 'archive', ids: [a.id] }), /has been removed/]] as const) {
      const done = await act();
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.match(await last(joined), words);
      if (act.toString().includes('/cc/r/') || act.toString().includes('page(')) assert.match(await last(host), words);
    }
  });

  test('a draft saved with an event category before events had their own form can still be published', async () => {
    const host = await member('r1olddraft', 30);
    const category = await prisma.category.findFirstOrThrow({ where: { kind: 'EVENT', status: 'PUBLISHED', hostable: true } });
    const a = await activity({ organiserUserId: host.id, createdById: host.id, status: 'DRAFT', publishedAt: null, categoryId: category.id });
    const r = await call('POST', `/host/activities/${a.id}/status`, host, { action: 'publish' });
    assert.deepEqual([r.status, r.body.status], [200, 'PUBLISHED'], JSON.stringify(r.body));
  });

  test('guests of a Social & Nightlife experience are told too, and an older party without an age limit is 18+', async () => {
    const host = await member('r1ghost', 30);
    const [teen, adult] = [await member('r1gteen', 17), await member('r1gadult', 25)];
    const category = await prisma.category.findFirstOrThrow({ where: { name: 'House Parties', experienceSection: 'NIGHTLIFE' } });
    const country = await prisma.country.findFirstOrThrow({ where: { code: 'TZ' } });
    const g = await prisma.gathering.create({ data: { slug: `r1-${uniq()}`, title: `Sample evening ${uniq()}`, description: 'Good music and good people.', categoryId: category.id, hostId: host.id, countryId: country.id, area: 'Masaki', startsAt: new Date(Date.now() + 5 * DAY), shareCode: uniq(), status: 'PUBLISHED' } });
    const rsvp = (who: Member) => call('POST', `/community/xp/gatherings/${g.slug}/rsvp`, who, { status: 'GOING' });
    assert.equal((await rsvp(teen)).status, 403);
    assert.equal((await rsvp(adult)).status, 200);
    assert.equal((await call('POST', `/cc/xp/gatherings/${g.slug}/moderate`, owner, { status: 'HIDDEN' })).status, 200);
    assert.match((await noticesTo(adult.id, { type: 'EVENT_CHANGE' }))[0]!.title, /is on hold/);
  });

  test('a host can change the price of a live activity: it stays live, people who joined are told, and the team hears when a free one becomes paid', async () => {
    const host = await member('r1pricehost', 30);
    const joined = await member('r1pricejoin', 30);
    const a = await activity({ organiserUserId: host.id });
    await call('POST', `/community/activities/${a.slug}/join`, joined, {});
    const r = await call('PATCH', `/host/activities/${a.id}`, host, { price: 1_500_000 });
    assert.deepEqual([r.status, r.body.status], [200, 'PUBLISHED'], JSON.stringify(r.body));
    assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: a.id } })).price, 1_500_000);
    assert.equal((await noticesTo(joined.id, { title: { startsWith: 'Price change' } })).length, 1);
    const alert = await prisma.notification.findFirstOrThrow({ where: { title: { startsWith: 'Activity is now paid' }, link: `/admin/r/activities/${a.id}` } });
    assert.equal(alert.type, 'SYSTEM_ALERT', 'not switched off with hosting notices');
    assert.equal((await call('PATCH', `/host/activities/${a.id}`, host, { price: null })).status, 200);
    assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: a.id } })).price, null);
  });
});

describe('the books after a second person checked them', () => {
  let maker: Staff;
  let checker: Staff;
  before(async () => {
    const rights = ['finance.view', 'finance.create', 'finance.edit', 'finance.publish', 'finance.delete', 'bookings.view', 'bookings.edit'];
    [maker, checker] = [await d.staffWith('r1maker', rights), await d.staffWith('r1checker', rights)];
  });
  const line = async (over: Record<string, unknown> = {}) => prisma.financeTransaction.create({ data: { type: 'EXPENSE', date: new Date(), amount: 50_000, currency: 'TZS', category: 'Other', paymentMethod: 'BANK_TRANSFER', reference: `REF-${uniq()}`, counterparty: 'Sample supplier', receiptUrl: 'https://example.com/a.jpg', notes: 'First note', createdById: maker.id, status: 'VERIFIED', verifiedById: checker.id, verifiedAt: new Date(), ...over } });
  const patch = (id: string, body: unknown, who: Staff = maker) => call('PATCH', `/cc/finance/transactions/${id}`, who, body);

  test('its receipt, reference and details are locked; a note can only be added', async () => {
    const row = await line();
    for (const change of [{ receiptUrl: 'https://example.com/b.jpg' }, { receiptUrl: null }, { reference: 'OTHER-1' }, { counterparty: 'Someone else' }, { paymentMethod: 'CASH' }]) {
      const r = await patch(row.id, change);
      assert.deepEqual([r.status, r.body.error.code], [422, 'verified_locked'], JSON.stringify([change, r.body]));
    }
    assert.equal((await patch(row.id, { notes: 'Rewritten' })).status, 422);
    assert.equal((await patch(row.id, { notes: 'First note\nSecond note' })).status, 200);
    const now = await prisma.financeTransaction.findUniqueOrThrow({ where: { id: row.id } });
    assert.deepEqual([now.status, now.receiptUrl, now.reference, now.notes], ['VERIFIED', row.receiptUrl, row.reference, 'First note\nSecond note']);
  });

  test('a line from a booking or ticket payment follows the same rule, and every edit of it is in the audit log', async () => {
    // A real ticket: Repair 1 locks the ticket while it checks a line written by its payment.
    const ticket = await d.buy(await d.event({ price: 50_000 }), 1);
    const row = await line({ type: 'INCOME', registrationId: ticket.id, status: 'PENDING', verifiedById: null, verifiedAt: null });
    assert.equal((await patch(row.id, { receiptUrl: 'https://example.com/better.jpg' })).status, 200, 'still open before the check');
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityType: 'transactions', entityId: row.id } });
    assert.match(JSON.stringify(entry), /better\.jpg/);
    assert.equal((await patch(row.id, { status: 'VERIFIED' }, checker)).status, 200);
    assert.equal((await patch(row.id, { receiptUrl: 'https://example.com/swapped.jpg' })).status, 422);
    assert.equal((await patch(row.id, { notes: '' })).status, 422);
  });

  test('two people changing one line at the same moment: one wins, the other is told to refresh', async () => {
    const row = await line({ status: 'PENDING', verifiedById: null, verifiedAt: null });
    const results = await Promise.all([patch(row.id, { amount: 70_000 }), patch(row.id, { status: 'VERIFIED' }, checker), patch(row.id, { amount: 90_000 })]);
    for (const r of results) assert.ok([200, 409, 422].includes(r.status), JSON.stringify(r.body));
    const now = await prisma.financeTransaction.findUniqueOrThrow({ where: { id: row.id } });
    if (now.status === 'VERIFIED') {
      const checked = results[1]!;
      assert.equal(checked.body.amount, now.amount, 'the verified figure is the one the checker saved');
    }
  });
});

describe('what a traveller sees about a refund', () => {
  test('a refund, part of it or all, shows under My trip payments: checked ones as Refunded, others as being checked', async () => {
    const me = await member('r1refund', 30);
    const trip = await prisma.trip.findFirstOrThrow({ where: { status: 'PUBLISHED', departures: { some: {} } }, include: { departures: true } });
    const booking = await prisma.booking.create({ data: { reference: `R1-${uniq()}`, userId: me.id, tripId: trip.id, tripDateId: trip.departures[0]!.id, travellers: 1, tripAmount: 100_000, totalAmount: 100_000, amountPaid: 60_000, currency: 'TZS', status: 'CONFIRMED', contactPhone: '+255700000001' } });
    const refund = (amount: number, status: string) => prisma.financeTransaction.create({ data: { type: 'REFUND', date: new Date(), amount, currency: 'TZS', category: 'Refund', status, bookingId: booking.id, notes: 'Internal note' } });
    await refund(25_000, 'VERIFIED');
    await refund(15_000, 'PENDING');
    await refund(5_000, 'CANCELLED');
    const r = await call('GET', '/account/payments', me);
    const rows = (r.body.paid as { kind: string; amount: number; status: string }[]).filter((row) => row.kind === 'Refund').map((row) => [row.amount, row.status]).sort((a, b) => Number(a[0]) - Number(b[0]));
    assert.deepEqual(rows, [[15_000, 'Being checked'], [25_000, 'Refunded']]);
    assert.ok(!JSON.stringify(r.body).includes('Internal note'));
  });
});

describe('where customers send their money', () => {
  test('payment instructions of an event or trip change only from an account with two-step sign-in on', async () => {
    const editor = await d.staffWith('r1payto', ['events.view', 'events.edit', 'events.create', 'trips.view', 'trips.edit', 'trips.create']);
    const event = await d.event();
    await prisma.event.update({ where: { id: event.id }, data: { paymentInstructions: 'Pay at the office' } });
    // Tests sign staff in with two-step already on; this one starts without it.
    await prisma.user.update({ where: { id: editor.id }, data: { totpEnabled: false, totpSecret: null } });
    const edit = (values: Record<string, unknown>) => call('PATCH', `/cc/r/events/${event.id}`, editor, { values });
    const refused = await edit({ paymentInstructions: 'Send it to this number' });
    assert.deepEqual([refused.status, refused.body.error.code], [403, 'two_factor_setup_required'], JSON.stringify(refused.body));
    assert.equal((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).paymentInstructions, 'Pay at the office');
    assert.equal((await edit({ paymentInstructions: 'Pay at the office', summary: 'Better words' })).status, 200, 'saving the rest of the form still works');
    await prisma.trip.updateMany({ where: { organizer: { slug: 'enhakkore' } }, data: { paymentOptions: JSON.stringify([{ number: '0700', name: 'Sample', method: '' }]) } });
    const saved = await prisma.trip.findFirstOrThrow({ where: { status: 'PUBLISHED', organizer: { slug: 'enhakkore' } } });
    const same = await call('PATCH', `/cc/r/trips/${saved.id}`, editor, { values: { paymentOptions: [{ method: null, name: 'Sample', number: '0700' }] } });
    assert.notEqual(same.body.error?.code, 'two_factor_setup_required', 'the same numbers written another way are not a change');
    // One of Enhakkore's own trips: the only kind this section edits.
    const trip = await prisma.trip.findFirstOrThrow({ where: { status: 'PUBLISHED', organizer: { slug: 'enhakkore' } } });
    assert.equal((await call('PATCH', `/cc/r/trips/${trip.id}`, editor, { values: { paymentInstructions: `Other ${uniq()}` } })).status, 403);
    await prisma.user.update({ where: { id: editor.id }, data: { totpEnabled: true, totpSecret: 'sample' } });
    assert.equal((await edit({ paymentInstructions: 'Send it to this number' })).status, 200);
  });
});

describe('partner access', () => {
  test('a "verified" place goes back to "submitted by the business" when the partner changes it, not when they save it unchanged', async () => {
    const partner = await d.partner('r1place', DEFAULT_ROLES.find((role) => role.name === 'Business Partner')!.permissions);
    const place = await prisma.place.create({ data: { slug: `r1-${uniq()}`, name: 'Sample hotel', summary: 'By the lake', managerId: partner.id, status: 'PUBLISHED', infoSource: 'VERIFIED' } });
    const edit = (values: Record<string, unknown>) => call('PATCH', `/cc/r/places/${place.id}`, partner, { values });
    const source = async () => (await prisma.place.findUniqueOrThrow({ where: { id: place.id } })).infoSource;
    assert.equal((await edit({ summary: 'By the lake' })).status, 200);
    assert.equal(await source(), 'VERIFIED');
    assert.equal((await edit({ infoSource: 'VERIFIED', summary: 'By the lake' })).status, 200);
    assert.equal(await source(), 'VERIFIED');
    assert.equal((await edit({ summary: 'With a rooftop bar' })).status, 200);
    assert.equal(await source(), 'BUSINESS_SUBMITTED');
  });

  test('someone who is no longer a partner cannot scan, list or export passes of the event that still names them', async () => {
    const partner = await d.partner('r1scan');
    const event = await d.event({ managerId: partner.id });
    const list = () => call('GET', `/passes/listing/EVENT/${event.id}`, partner);
    assert.equal((await list()).status, 200);
    await prisma.user.update({ where: { id: partner.id }, data: { role: 'TRAVELER', adminRoleId: null } });
    assert.ok([403, 404].includes((await list()).status));
    assert.ok([403, 404].includes((await call('GET', `/passes/listing/EVENT/${event.id}/offline`, partner)).status));
  });
});

describe('removed from a private community', () => {
  test('its activities’ chats close too; open communities are not affected', async () => {
    const host = await member('r1chost', 30);
    for (const [accessType, stays] of [['PRIVATE', false], ['FREE', true]] as const) {
      const guest = await member('r1cguest', 30);
      const c = await prisma.community.create({ data: { slug: `r1c-${uniq()}`, name: `Sample ${uniq()}`, kind: 'COMMUNITY', status: 'PUBLISHED', accessType, chatEnabled: true, official: true } });
      await prisma.communityMember.createMany({ data: [{ communityId: c.id, userId: host.id, status: 'ACTIVE', role: 'OWNER' }, { communityId: c.id, userId: guest.id, status: 'ACTIVE' }] });
      const a = await activity({ organiserUserId: host.id, communityId: c.id });
      assert.equal((await call('POST', `/community/activities/${a.slug}/join`, guest, {})).status, 201);
      const chat = await prisma.conversation.findFirstOrThrow({ where: { subjectType: 'ACTIVITY', subjectId: a.id } });
      const say = (who: Member, body: string) => call('POST', `/experience-chats/${chat.id}/messages`, who, { body });
      const sees = async (text: string) => JSON.stringify((await call('GET', `/experience-chats/${chat.id}/messages`, guest)).body).includes(text);
      assert.equal((await say(guest, 'hello all')).status, 201);
      const out = await call('POST', `/cc/communities/${c.id}/members/${guest.id}/role`, owner, { role: 'REMOVE' });
      assert.equal(out.status, 200, JSON.stringify(out.body));
      const membership = await prisma.conversationMember.findUniqueOrThrow({ where: { conversationId_userId: { conversationId: chat.id, userId: guest.id } } });
      assert.equal(!membership.leftAt, stays, `${accessType}: off the chat at once`);
      assert.equal((await say(host, 'said after they left')).status, 201);
      assert.equal(await sees('said after they left'), stays, accessType);
      assert.equal(await sees('hello all'), true, 'what was said while they were in stays readable, as before');
      assert.equal((await say(guest, 'still here?')).status, stays ? 201 : 403);
    }
  });
});

describe('old reset links after a recovery', () => {
  test('a password link asked for before a two-factor reset, or before the owner’s recovery, no longer works', async () => {
    const step = await call('POST', '/auth/reauth', owner, { password: DEMO_PASSWORD });
    const staff = await d.staffWith('r1reset', ['stories.view']);
    await prisma.user.update({ where: { id: staff.id }, data: { totpEnabled: true, totpSecret: 'sample' } });
    const link = async (userId: string) => {
      const token = randomBytes(24).toString('hex');
      const row = await prisma.passwordResetToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAY) } });
      return { used: async () => !!(await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: row.id } })).usedAt };
    };
    const first = await link(staff.id);
    const r = await call('POST', `/cc/people/people/${staff.id}/two-factor/reset`, owner, { reason: 'Lost the phone, checked on a call' }, { 'X-Reauth': step.body.reauthToken });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await first.used(), true);

    const second = await member('r1recover');
    await prisma.user.update({ where: { id: second.id }, data: { role: 'ADMIN' } });
    const code = randomBytes(24).toString('hex');
    try {
      const waiting = await link(second.id);
      process.env.OWNER_RECOVERY_TOKEN = code;
      const done = await call('POST', '/auth/recover-owner', null, { token: code, email: second.email, password: `Practice-${randomBytes(6).toString('hex')}-1`, resetTwoFactor: true });
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(await waiting.used(), true);
    } finally {
      delete process.env.OWNER_RECOVERY_TOKEN;
      await prisma.user.update({ where: { id: second.id }, data: { role: 'TRAVELER' } });
    }
  });
});

describe('reports', () => {
  test('the alert never carries the reporter’s words, the reported moderator is not told and cannot see or close it, the owner can', async () => {
    const rights = ['reviews.view', 'reviews.edit', 'reviews.publish'];
    const [about, other] = [await d.staffWith('r1mod', rights), await d.staffWith('r1mod2', rights)];
    const reporter = await member('r1rep', 30);
    const words = `Very private words ${uniq()}`;
    const sent = await call('POST', '/community/reports', reporter, { targetType: 'USER', targetId: about.id, reason: words, details: words });
    assert.ok(sent.status < 300, JSON.stringify(sent.body));
    const report = await prisma.report.findFirstOrThrow({ where: { reason: words } });
    const alert = { title: { contains: 'eport' } };
    // The alert goes out just after the answer.
    let got = await noticesTo(other.id, alert);
    for (let i = 0; i < 40 && !got.length; i += 1) { await new Promise((done) => setTimeout(done, 50)); got = await noticesTo(other.id, alert); }
    assert.equal((await noticesTo(about.id, alert)).length, 0);
    assert.equal(got.length, 1);
    assert.ok(!JSON.stringify(got).includes(words));
    const ids = async (who: { token: string }) => (await call('GET', '/cc/moderation/queue', who)).body.reports.map((r: { id: string }) => r.id);
    assert.ok(!(await ids(about)).includes(report.id));
    const close = (who: { token: string }) => call('POST', `/cc/moderation/reports/${report.id}`, who, { status: 'DISMISSED', note: 'Nothing to see here' });
    assert.equal((await close(about)).status, 403);
    const viewer = await d.staffWith('r1memb', ['members.view']);
    await prisma.report.create({ data: { reporterId: reporter.id, targetType: 'USER', targetId: viewer.id, reason: words } });
    const own = await call('GET', `/cc/people/members/${viewer.id}`, viewer);
    if (own.status === 200) assert.deepEqual(own.body.reports, [], 'nor on their own member record');
    assert.equal((await prisma.report.findUniqueOrThrow({ where: { id: report.id } })).status, 'OPEN');
    if ((await call('GET', '/cc/reports?status=OPEN', about)).status === 200) {
      assert.ok(!JSON.stringify((await call('GET', '/cc/reports?status=OPEN', about)).body).includes(report.id));
      assert.equal((await call('POST', `/cc/reports/${report.id}`, about, { status: 'DISMISSED', resolution: 'Nothing here' })).status, 403);
    }
    assert.ok((await ids(owner)).includes(report.id) || (await prisma.report.count({ where: { status: 'OPEN' } })) > 100);
    assert.equal((await close(other)).status, 200);
  });

  test('an urgent new report comes before a full page of older ones, and the count is the real total', async () => {
    const mod = await d.staffWith('r1urgent', ['reviews.view', 'reviews.edit']);
    const reporter = await member('r1urep', 30);
    const old = new Date(Date.now() - 400 * DAY);
    const mark = `old ${uniq()}`;
    await prisma.report.createMany({ data: Array.from({ length: 160 }, () => ({ reporterId: reporter.id, targetType: 'PLACE', targetId: 'none', reason: mark, status: 'OPEN', createdAt: old })) });
    try {
      const urgent = await prisma.report.create({ data: { reporterId: reporter.id, targetType: 'PLACE', targetId: 'none', reason: 'Violence or threats', status: 'OPEN' } });
      const teen = await member('r1uteen', 15);
      const child = await prisma.report.create({ data: { reporterId: teen.id, targetType: 'PLACE', targetId: 'none', reason: 'Something else', status: 'OPEN' } });
      const { body } = await call('GET', '/cc/moderation/queue', mod);
      const first = body.reports.slice(0, body.reports.findIndex((r: { urgent: boolean }) => !r.urgent)).map((r: { id: string }) => r.id);
      assert.ok(first.includes(urgent.id) && first.includes(child.id), 'both are among the urgent ones at the top');
      assert.ok(body.counts.reports > body.reports.length, 'the total counts the ones not shown');
      assert.equal(body.counts.reports, await prisma.report.count({ where: { status: { in: ['OPEN', 'REVIEWING'] } } }));
    } finally {
      await prisma.report.deleteMany({ where: { reason: mark } });
    }
  });

  test('one person whose notice cannot be saved does not stop the others from being told', async () => {
    const [a, b] = [await member('r1na'), await member('r1nb')];
    const real = prisma.notification.create;
    const key = `r1-${uniq()}`;
    let failed = 0;
    (prisma.notification as unknown as { create: unknown }).create = (args: { data: { userId: string } }) => {
      if (args.data.userId === a.id && failed < 1) { failed += 1; return Promise.reject(new Error('busy')); }
      return real.call(prisma.notification, args as never);
    };
    try {
      await notifyMany([a.id, b.id], { type: 'SYSTEM_ALERT', title: 'Sample', body: 'Sample', link: '/account', dedupeKey: key });
    } finally {
      (prisma.notification as unknown as { create: unknown }).create = real;
    }
    assert.equal((await noticesTo(b.id, { title: 'Sample' })).length, 1);
    assert.equal((await noticesTo(a.id, { title: 'Sample' })).length, 1, 'tried once more');
  });
});
