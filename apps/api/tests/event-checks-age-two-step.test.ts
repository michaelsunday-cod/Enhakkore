import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { HOST_OPTIONS, LARGE_EVENT, isAdultsOnlyCategory } from '@enhakkore/shared';
import { prisma } from './helpers';
import { openTicketDesk, reg, uniq, type Staff, type TicketDesk } from './ticketDesk';

/**
 * The owner's decisions of 30 December 2026, checked by calling the API directly, whatever a page shows:
 * B. the older create forms cannot get round the event checks;
 * C. events for adults check the age of everyone who registers;
 * D. recording a payment needs two-step sign-in.
 */
let d: TicketDesk;
let country: string;
type Member = { id: string; token: string };
const DAY = 86_400_000;
const yearsAgo = (years: number) => { const t = new Date(); t.setUTCFullYear(t.getUTCFullYear() - years, t.getUTCMonth(), 1); return t; };
const call = (method: string, path: string, who: { token: string } | null, body?: unknown) => d.api.request(method, path, { token: who?.token, body });
const member = async (prefix: string, dateOfBirth: Date | null): Promise<Member> => {
  const m = await d.api.register(prefix);
  await prisma.user.update({ where: { id: m.id }, data: { dateOfBirth } });
  return m;
};

before(async () => {
  d = await openTicketDesk();
  country = (await prisma.country.findFirstOrThrow({ where: { code: 'TZ' } })).id;
});
after(async () => { await d.api.close(); });

describe('B. the older create forms and events', () => {
  const OLD_WAYS = ['/community/activities/submit', '/host/activities'];
  const old = (categoryId: string, over: Record<string, unknown> = {}) => ({
    title: `Sample event ${uniq()}`, description: 'A sample event sent through an older form.', categoryId, countryId: country, meetingPoint: 'Town hall',
    startsAt: new Date(Date.now() + 20 * DAY).toISOString(), organiserPhone: '+255 700 000 009', acceptedRules: true, publish: true, ...over,
  });
  const eventCategories = () => prisma.category.findMany({ where: { kind: 'EVENT', status: 'PUBLISHED' } });
  const draft = (host: Member, categoryId: string, over: Record<string, unknown> = {}) =>
    prisma.activity.create({ data: { slug: `b-${uniq()}`, title: `Old draft ${uniq()}`, summary: 'A sample', description: 'A sample draft for the tests', startsAt: new Date(Date.now() + 20 * DAY), status: 'DRAFT', organiserName: 'Sample host', organiserUserId: host.id, createdById: host.id, source: 'COMMUNITY', categoryId, ...over } });
  const publish = (host: Member, id: string) => call('POST', `/host/activities/${id}/status`, host, { action: 'publish' });

  test('every event category is refused by both older forms: free, paid, over 100 people, as a draft or to publish', async () => {
    const host = await member('bold', yearsAgo(30));
    const before = await prisma.activity.count({ where: { organiserUserId: host.id } });
    const categories = await eventCategories();
    assert.ok(categories.some((c) => c.slug === 'government-and-official') && categories.some((c) => c.slug === 'business-and-networking'));
    const kinds = [{}, { paid: true, price: 1_500_000 }, { capacity: LARGE_EVENT + 1 }, { publish: false }];
    // Every category once, going round the kinds; the main ones with every kind.
    const cases = categories.flatMap((c, i) => (c.slug.includes('--') ? [kinds[i % kinds.length]!] : kinds).map((over) => ({ c, over })));
    for (const way of OLD_WAYS) {
      for (const { c, over } of cases) {
        const r = await call('POST', way, host, old(c.id, over));
        assert.ok(r.status === 422 && ['use_event_form', undefined, 'unprocessable'].includes(r.body.error.code), `${way} ${c.slug} ${JSON.stringify(over)}: ${r.status} ${JSON.stringify(r.body)}`);
        if (c.hostable) assert.equal(r.body.error.code, 'use_event_form');
      }
    }
    assert.equal(await prisma.activity.count({ where: { organiserUserId: host.id } }), before, 'nothing was saved');
  });

  test('a draft saved earlier in an event category goes live only when the event form would publish it at once', async () => {
    const host = await member('bdraft', yearsAgo(30));
    const by = async (slug: string) => (await prisma.category.findUniqueOrThrow({ where: { kind_slug: { kind: 'EVENT', slug } } })).id;
    const plain = await by('charity-and-fundraising');
    const held: [string, string, Record<string, unknown>][] = [
      ['paid', plain, { price: 1_500_000 }],
      ['over 100 people', plain, { capacity: LARGE_EVENT + 1 }],
      ['official', await by('government-and-official'), {}],
      ...(await Promise.all(HOST_OPTIONS.filter((o) => o.destination === 'EVENT' && (o.commercial || o.official)).map(async (o) => [o.label, await by(o.categorySlugs![0]!), {}] as [string, string, Record<string, unknown>]))),
    ];
    const marked = await prisma.category.create({ data: { kind: 'EVENT', slug: `b-marked-${uniq()}`, name: 'Marked kind', status: 'PUBLISHED', hostable: true, requiresReview: true } });
    held.push(['a category the team marked', marked.id, {}]);
    for (const [why, categoryId, over] of held) {
      const a = await draft(host, categoryId, over);
      const r = await publish(host, a.id);
      assert.deepEqual([r.status, r.body.error?.code], [422, 'use_event_form'], `${why}: ${JSON.stringify(r.body)}`);
      assert.equal((await prisma.activity.findUniqueOrThrow({ where: { id: a.id } })).status, 'DRAFT', why);
    }
    const fine = await draft(host, plain, { capacity: LARGE_EVENT });
    const live = await publish(host, fine.id);
    assert.equal(live.body.status, 'PUBLISHED', JSON.stringify(live.body));
    // Live now: it cannot become paid, or pass 100 people, without the event checks.
    for (const change of [{ price: 1_500_000 }, { capacity: LARGE_EVENT + 1 }]) {
      const r = await call('PATCH', `/host/activities/${fine.id}`, host, change);
      assert.deepEqual([r.status, r.body.error?.code], [422, 'use_event_form'], JSON.stringify(r.body));
    }
    const after = await prisma.activity.findUniqueOrThrow({ where: { id: fine.id } });
    assert.deepEqual([after.price, after.capacity], [null, LARGE_EVENT]);
    assert.equal((await call('PATCH', `/host/activities/${fine.id}`, host, { title: 'A better title' })).status, 200, 'other edits still work');
  });

  test('an activity is still live at once, paid and large, and can grow', async () => {
    const host = await member('bact', yearsAgo(30));
    const sport = await prisma.category.findUniqueOrThrow({ where: { kind_slug: { kind: 'ACTIVITY', slug: 'basketball' } } });
    for (const way of OLD_WAYS) {
      const r = await call('POST', way, host, old(sport.id, { paid: true, price: 1_500_000, capacity: 5000 }));
      assert.deepEqual([r.status, r.body.status], [201, 'PUBLISHED'], JSON.stringify(r.body));
      assert.equal((await call('PATCH', `/host/activities/${r.body.id}`, host, { price: 2_000_000, capacity: 6000 })).status, 200);
    }
  });
});

describe('C. registering for an event for adults', () => {
  let phone = 0;
  const register = (event: Awaited<ReturnType<TicketDesk['event']>>, who: Member | null, over: Record<string, unknown> = {}) =>
    call('POST', `/community/events/${event.slug}/register`, who, { ticketId: event.tickets[0]!.id, quantity: 1, name: 'Sample Guest', phone: `+25571${String(1_000_000 + (phone += 1))}`, ...over });
  const eventWith = async (data: Record<string, unknown>, price = 0) => {
    const e = await d.event({ price });
    await prisma.event.update({ where: { id: e.id }, data });
    return e;
  };
  const refusedOnly = async (e: Awaited<ReturnType<typeof eventWith>>, label: string) => {
    const guest = await register(e, null);
    assert.deepEqual([guest.status, guest.body.error?.code], [401, 'sign_in_required'], `${label}, guest: ${JSON.stringify(guest.body)}`);
    const invalid = await register(e, { id: '', token: 'not-a-session' });
    assert.equal(invalid.status, 401, `${label}, invalid session`);
    // A date of birth typed into the request proves nothing.
    assert.equal((await register(e, null, { dateOfBirth: '1990-01-01', age: 30 })).status, 401, label);
    const none = await register(e, await member('cnodob', null), { dateOfBirth: '1990-01-01' });
    assert.deepEqual([none.status, none.body.error?.code], [403, 'dob_required'], `${label}, no date of birth`);
    const teen = await register(e, await member('cteen', yearsAgo(17)));
    assert.deepEqual([teen.status, teen.body.error?.code], [403, 'age_restricted'], `${label}, 17`);
    assert.equal(await prisma.eventRegistration.count({ where: { eventId: e.id } }), 0, `${label}: nothing was saved`);
    assert.equal((await prisma.eventTicket.findUniqueOrThrow({ where: { id: e.tickets[0]!.id } })).sold, 0, `${label}: no ticket was taken`);
  };

  test('18+ however it is written, free or paid: guests, people with no date of birth and 17-year-olds are refused, an 18-year-old gets in', async () => {
    for (const [ageRestriction, price] of [['18+', 0], ['18+', 10_000], ['Adults only', 0], ['18 and over', 0], ['Over 18s', 0]] as const) {
      const e = await eventWith({ ageRestriction }, price);
      await refusedOnly(e, `${ageRestriction} at ${price}`);
      const adult = await register(e, await member('cadult', yearsAgo(18)));
      assert.equal(adult.status, 201, JSON.stringify(adult.body));
    }
  });

  test('the day before an 18th birthday is still too young; the birthday itself is not', async () => {
    const e = await eventWith({ ageRestriction: '18+' });
    const today = new Date();
    const birthday = (offsetDays: number) => new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate() + offsetDays));
    assert.equal((await register(e, await member('cday', birthday(2)))).status, 403);
    assert.equal((await register(e, await member('cday', birthday(0)))).status, 201);
  });

  test('a party or night out is 18+ by its category or subcategory, also when nobody wrote it down; 21+ needs 21', async () => {
    const parent = await prisma.category.create({ data: { kind: 'EVENT', slug: `c-evenings-${uniq()}`, name: 'Evenings', status: 'PUBLISHED' } });
    const party = await prisma.category.create({ data: { kind: 'EVENT', slug: `c-${uniq()}-parties`, name: 'Parties', status: 'PUBLISHED' } });
    assert.ok(isAdultsOnlyCategory(party));
    await refusedOnly(await eventWith({ categoryId: party.id }), 'category');
    await refusedOnly(await eventWith({ categoryId: parent.id, subcategoryId: party.id }), 'subcategory');
    const e = await eventWith({ ageRestriction: '21+' });
    assert.equal((await register(e, await member('c20', yearsAgo(20)))).status, 403);
    assert.equal((await register(e, await member('c21', yearsAgo(21)))).status, 201);
  });

  test('events without an adult limit are unchanged: guests, teenagers and people with no date of birth register', async () => {
    for (const ageRestriction of [null, 'All ages', '16+', 'Under 18s with a parent']) {
      const e = await eventWith({ ageRestriction });
      for (const who of [null, await member('copen', null), await member('copen', yearsAgo(15))]) {
        const r = await register(e, who);
        assert.equal(r.status, 201, `${ageRestriction}: ${JSON.stringify(r.body)}`);
      }
    }
  });

  test('the event page tells a visitor before they start', async () => {
    const adults = await eventWith({ ageRestriction: 'Adults only' });
    assert.equal((await call('GET', `/public/events/${adults.slug}`, null)).body.minAge, 18);
    const all = await eventWith({ ageRestriction: '16+' });
    assert.equal((await call('GET', `/public/events/${all.slug}`, null)).body.minAge, null);
  });

  test('staff cannot let in a member who is too young: not by confirming, and not by recording the payment', async () => {
    const e = await d.event({ price: 10_000 });
    const teen = await member('cstaff', yearsAgo(17));
    const bought = await d.buy(e, 1, { member: teen as never });
    const cancelled = await d.buy(e, 1, { member: (await member('cstaff', yearsAgo(17))) as never });
    await prisma.eventRegistration.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });
    // The limit was added after they registered.
    await prisma.event.update({ where: { id: e.id }, data: { ageRestriction: '18+' } });
    const owner = { token: d.owner };
    for (const id of [bought.id, cancelled.id]) {
      const r = await call('POST', `/cc/registrations/${id}/status`, owner, { status: 'CONFIRMED', reason: 'Asked to be let in' });
      assert.deepEqual([r.status, r.body.error?.code], [409, 'age_restricted'], JSON.stringify(r.body));
    }
    const paid = await call('POST', `/cc/registrations/${bought.id}/payments`, owner, { amount: 10_000, currency: 'TZS', method: 'CASH', note: 'Paid in cash by the member to the desk at the venue', confirmWhenPaid: true });
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    const row = await reg(bought.id);
    assert.deepEqual([row.status, row.amountPaid], ['PENDING_PAYMENT', 10_000], 'the money is on the books, the place is not confirmed');
  });
});

describe('C2. the two other ways staff could confirm a ticket', () => {
  test('“Open again”: a closed ticket of someone too young is not opened again, and nothing changes; an adult’s is', async () => {
    const e = await d.event({ price: 10_000 });
    const [teen, adult] = [await member('creopen', yearsAgo(17)), await member('creopen', yearsAgo(30))];
    const ids = [];
    for (const who of [teen, adult]) {
      const t = await d.buy(e, 1, { member: who as never });
      await d.ok(d.pay(t.id, 10_000));
      await d.ok(d.close(t.id));
      ids.push(t.id);
    }
    // The limit was added after they bought, paid and were closed.
    await prisma.event.update({ where: { id: e.id }, data: { ageRestriction: '18+' } });
    const before = await reg(ids[0]!);
    const refused = await d.reopen(ids[0]!, 10_000);
    assert.deepEqual([refused.status, refused.body.error?.code], [409, 'age_restricted'], JSON.stringify(refused.body));
    const after = await reg(ids[0]!);
    assert.deepEqual([after.status, after.amountPaid, after.updatedAt.toISOString()], [before.status, before.amountPaid, before.updatedAt.toISOString()], 'nothing saved');
    assert.equal((await d.reopen(ids[1]!, 10_000)).status, 200);
    assert.equal((await reg(ids[1]!)).status, 'CONFIRMED');
  });

  test('cancelling some tickets never confirms the rest for someone too young; for an adult it does', async () => {
    const e = await d.event({ price: 10_000 });
    const [teen, adult] = [await member('ccsome', yearsAgo(17)), await member('ccsome', yearsAgo(30))];
    const ids = [];
    for (const who of [teen, adult]) {
      const t = await d.buy(e, 2, { member: who as never });
      await d.ok(d.pay(t.id, 10_000));
      assert.equal((await reg(t.id)).status, 'PENDING_PAYMENT');
      ids.push(t.id);
    }
    await prisma.event.update({ where: { id: e.id }, data: { ageRestriction: '18+' } });
    // One ticket goes: the 10,000 held now covers the one left.
    assert.equal((await d.cancelSome(ids[0]!, 1)).status, 200);
    assert.equal((await reg(ids[0]!)).status, 'PENDING_PAYMENT', 'the money is on the books, the place is not confirmed');
    assert.equal((await d.cancelSome(ids[1]!, 1)).status, 200);
    assert.equal((await reg(ids[1]!)).status, 'CONFIRMED');
  });

  test('events without an adult limit: both stay as they were for a teenager', async () => {
    const e = await d.event({ price: 10_000 });
    const teen = await member('cnolimit', yearsAgo(15));
    const a = await d.buy(e, 1, { member: teen as never });
    await d.ok(d.pay(a.id, 10_000));
    await d.ok(d.close(a.id));
    assert.equal((await d.reopen(a.id, 10_000)).status, 200);
    assert.equal((await reg(a.id)).status, 'CONFIRMED');
    const b = await d.buy(e, 2, { member: (await member('cnolimit', yearsAgo(15))) as never });
    await d.ok(d.pay(b.id, 10_000));
    await d.ok(d.cancelSome(b.id, 1));
    assert.equal((await reg(b.id)).status, 'CONFIRMED');
  });
});

describe('D. recording a payment and two-step sign-in', () => {
  const twoStep = (staff: Staff, on: boolean) => prisma.user.update({ where: { id: staff.id }, data: on ? { totpEnabled: true, totpSecret: 'sample' } : { totpEnabled: false, totpSecret: null } });
  const NEEDED = [403, 'two_factor_setup_required'];
  const pay = (amount: number) => ({ amount, currency: 'TZS', method: 'MOBILE_MONEY', reference: `D${uniq()}` });

  test('on a trip application: refused without it and nothing is saved, recorded with it', async () => {
    const staff = await d.staffWith('dtrip', ['bookings.view', 'bookings.edit']);
    const { booking } = await d.paidBooking({ price: 100_000, paid: 10_000 });
    const lines = () => Promise.all([prisma.payment.count({ where: { bookingId: booking.id } }), prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }).then((b) => b.amountPaid)]);
    const send = () => call('POST', `/cc/applications/${booking.id}/payments`, staff, pay(20_000));
    const at = await lines();
    await twoStep(staff, false);
    const refused = await send();
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    assert.deepEqual(await lines(), at);
    await twoStep(staff, true);
    const done = await send();
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(await lines(), [at[0] + 1, at[1] + 20_000]);
  });

  test('on an event registration: the same', async () => {
    const staff = await d.staffWith('devent', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit']);
    const bought = await d.buy(await d.event({ price: 10_000 }), 1);
    const send = () => call('POST', `/cc/registrations/${bought.id}/payments`, staff, pay(10_000));
    await twoStep(staff, false);
    const refused = await send();
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    assert.equal((await reg(bought.id)).amountPaid, 0);
    await twoStep(staff, true);
    assert.equal((await send()).status, 200);
    assert.equal((await reg(bought.id)).amountPaid, 10_000);
  });

  test('approving a trip receipt: the same; starting the check and turning it down stay open', async () => {
    const staff = await d.staffWith('dreceipt', ['bookings.view', 'bookings.edit']);
    const { booking, member: traveller } = await d.paidBooking({ price: 100_000, paid: 10_000 });
    const receipt = () => prisma.paymentReceipt.create({ data: { reference: `RCT-${uniq()}`, bookingId: booking.id, userId: traveller.id, amount: 20_000, currency: 'TZS', methodName: 'Mobile money', transactionRef: `R${uniq()}`, status: 'SUBMITTED' } });
    const decide = (id: string, action: string) => call('POST', `/cc/receipts/${id}/decision`, staff, { action, ...(action === 'reject' ? { note: 'The money did not arrive.' } : {}) });
    const [one, two] = [await receipt(), await receipt()];
    await twoStep(staff, false);
    const refused = await decide(one.id, 'approve');
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    assert.equal((await prisma.paymentReceipt.findUniqueOrThrow({ where: { id: one.id } })).status, 'SUBMITTED');
    assert.equal((await decide(one.id, 'verify')).status, 200);
    assert.equal((await decide(two.id, 'reject')).status, 200);
    await twoStep(staff, true);
    const done = await decide(one.id, 'approve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).amountPaid, 30_000);
  });

  test('a line in the books: finance staff without it are refused too', async () => {
    const staff = await d.staffWith('dbooks', ['finance.view', 'finance.create', 'bookings.edit']);
    await twoStep(staff, false);
    const r = await call('POST', '/cc/finance/transactions', staff, { type: 'INCOME', amount: 1000, currency: 'TZS', date: '2026-12-01', division: 'EVENTS', category: 'TICKET_SALES' });
    assert.deepEqual([r.status, r.body.error?.code], NEEDED, JSON.stringify(r.body));
  });

  test('payment instructions of an event: refused without it, saved with it, also for staff who may edit bookings', async () => {
    const staff = await d.staffWith('dpayto', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit']);
    const event = await d.event();
    const edit = () => call('PATCH', `/cc/r/events/${event.id}`, staff, { values: { paymentInstructions: 'Pay to the new number' } });
    await twoStep(staff, false);
    const refused = await edit();
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    assert.equal((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).paymentInstructions, null);
    await twoStep(staff, true);
    assert.equal((await edit()).status, 200);
  });

  test('confirming a ticket without payment: refused without it (bookings.edit does not help), done with it', async () => {
    const staff = await d.staffWith('dunpaidt', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit', 'bookings.confirm_unpaid']);
    const bought = await d.buy(await d.event({ price: 10_000 }), 1);
    const send = () => d.post(staff, bought.id, 'status', { status: 'CONFIRMED', reason: 'Guest of the organiser, agreed in writing' });
    await twoStep(staff, false);
    const refused = await send();
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    const after = await reg(bought.id);
    assert.deepEqual([after.status, after.unpaidConfirmReason], ['PENDING_PAYMENT', null]);
    await twoStep(staff, true);
    assert.equal((await send()).status, 200);
    assert.equal((await reg(bought.id)).status, 'CONFIRMED');
  });

  test('confirming a trip application without payment: the same; approving it (no money) stays open', async () => {
    const staff = await d.staffWith('dunpaidb', ['bookings.view', 'bookings.edit', 'bookings.confirm_unpaid']);
    const { booking } = await d.apply((await d.departure({ price: 100_000 })).id, 1);
    const decide = (action: string) => call('POST', `/cc/applications/${booking.id}/decision`, staff, { action, reason: 'Sponsored place, agreed with the owner' });
    await twoStep(staff, false);
    assert.equal((await decide('approve')).status, 200, 'not a money decision');
    const refused = await decide('confirm');
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, 'PENDING_PAYMENT');
    await twoStep(staff, true);
    assert.equal((await decide('confirm')).status, 200);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, 'CONFIRMED');
  });

  test('without the permission to confirm without payment, two-step sign-in does not help', async () => {
    const staff = await d.staffWith('dnounpaid', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit']);
    await twoStep(staff, true);
    const bought = await d.buy(await d.event({ price: 10_000 }), 1);
    const r = await d.post(staff, bought.id, 'status', { status: 'CONFIRMED', reason: 'Guest of the organiser, agreed in writing' });
    assert.deepEqual([r.status, r.body.error?.code], [403, 'confirm_unpaid_forbidden'], JSON.stringify(r.body));
    assert.equal((await reg(bought.id)).status, 'PENDING_PAYMENT');
  });

  test('opening a closed ticket again: refused without it and nothing changes, done with it', async () => {
    const staff = await d.staffWith('dreopen', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit']);
    const t = await d.buy(await d.event({ price: 10_000 }), 1);
    await d.ok(d.pay(t.id, 10_000));
    await d.ok(d.close(t.id));
    const before = await reg(t.id);
    await twoStep(staff, false);
    const refused = await d.reopen(t.id, 10_000, {}, staff);
    assert.deepEqual([refused.status, refused.body.error?.code], NEEDED, JSON.stringify(refused.body));
    const after = await reg(t.id);
    assert.deepEqual([after.status, after.updatedAt.toISOString()], [before.status, before.updatedAt.toISOString()]);
    await twoStep(staff, true);
    assert.equal((await d.reopen(t.id, 10_000, {}, staff)).status, 200);
    assert.equal((await reg(t.id)).status, 'CONFIRMED');
  });

  test('two-step sign-in turned off after signing in: the same session is refused at once (read live)', async () => {
    const staff = await d.staffWith('dlapsed', ['events.view', 'events.edit', 'bookings.view', 'bookings.edit', 'bookings.confirm_unpaid']);
    await twoStep(staff, true);
    const [a, b] = [await d.buy(await d.event({ price: 10_000 }), 1), await d.buy(await d.event({ price: 10_000 }), 1)];
    assert.equal((await call('POST', `/cc/registrations/${a.id}/payments`, staff, pay(10_000))).status, 200);
    await twoStep(staff, false);
    const r = await call('POST', `/cc/registrations/${b.id}/payments`, staff, pay(10_000));
    assert.deepEqual([r.status, r.body.error?.code], NEEDED, JSON.stringify(r.body));
    const u = await d.post(staff, b.id, 'status', { status: 'CONFIRMED', reason: 'Guest of the organiser, agreed in writing' });
    assert.deepEqual([u.status, u.body.error?.code], NEEDED, JSON.stringify(u.body));
    assert.deepEqual([(await reg(b.id)).amountPaid, (await reg(b.id)).status], [0, 'PENDING_PAYMENT']);
  });

  test('direct requests: no sign-in is refused; a member is refused; ordinary work (check-in of a paid ticket) stays open', async () => {
    const t = await d.buy(await d.event({ price: 10_000 }), 1);
    for (const path of ['payments', 'reopen', 'status']) {
      assert.equal((await call('POST', `/cc/registrations/${t.id}/${path}`, null, { status: 'CONFIRMED' })).status, 401, path);
      const asMember = await call('POST', `/cc/registrations/${t.id}/${path}`, t.member, { status: 'CONFIRMED', reason: 'I would like to be let in' });
      assert.equal(asMember.status, 403, `${path} ${JSON.stringify(asMember.body)}`);
    }
    assert.deepEqual([(await reg(t.id)).status, (await reg(t.id)).amountPaid], ['PENDING_PAYMENT', 0]);
    const staff = await d.staffWith('dcheckin', ['events.view', 'events.edit']);
    await twoStep(staff, false);
    await d.ok(d.pay(t.id, 10_000));
    const checkIn = await call('POST', '/cc/registrations/check-in', staff, { reference: t.reference, count: 1 });
    assert.equal(checkIn.status, 200, JSON.stringify(checkIn.body));
  });
});
