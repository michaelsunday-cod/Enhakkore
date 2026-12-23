import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { prisma } from './helpers';
import { openTicketDesk, reg, uniq, type Staff, type TicketDesk } from './ticketDesk';

/** A Business Partner sees the people of the events it manages, checks them in, and moves no ticket money. */
let d: TicketDesk;
let own: Staff;
let other: Staff;
let team: Staff;
let mine: { id: string; reference: string; eventId: string; name: string };
let theirs: { id: string; reference: string; eventId: string; name: string; userId: string };

before(async () => {
  d = await openTicketDesk();
  own = await d.partner('tk-own');
  other = await d.partner('tk-other');
  team = await d.staffWith('tk-team', ['events.view', 'events.edit']);
  const make = async (managerId: string) => {
    const on = await d.event({ managerId });
    const bought = await d.buy(on, 2);
    const name = `Sample ${bought.reference}`;
    await prisma.eventRegistration.update({ where: { id: bought.id }, data: { name, unpaidConfirmReason: `Team note ${bought.reference}` } });
    return { id: bought.id, reference: bought.reference, eventId: on.id, name, userId: bought.member.id };
  };
  mine = await make(own.id);
  theirs = await make(other.id);
});
after(async () => { await d.api.close(); });

const get = (path: string, token = own.token) => d.api.request('GET', path, { token });
const post = (path: string, body: unknown, token = own.token) => d.api.request('POST', path, { token, body });

describe('reading', () => {
  test('the list, its search and its totals hold only the partner’s own events', async () => {
    for (const query of [`?q=${theirs.reference}`, `?q=${encodeURIComponent(theirs.name)}`, `?eventId=${theirs.eventId}`]) {
      const r = await get(`/cc/registrations${query}`);
      assert.equal(r.status, 200, query);
      assert.deepEqual([r.body.items, r.body.total], [[], 0], query);
    }
    const all = await get('/cc/registrations');
    assert.deepEqual(all.body.items.map((row: any) => row.reference), [mine.reference]);
    assert.equal(all.body.total, 1);
    assert.doesNotMatch(JSON.stringify(all.body), /Team note|unpaidConfirm(Reason|edBy)/, 'nor the team’s own notes');
  });

  test('the event summary: their own without the books, another partner’s reads as not existing', async () => {
    const summary = await get(`/cc/events/${mine.eventId}/summary`);
    assert.equal(summary.status, 200);
    assert.equal(summary.body.sold, 2);
    assert.equal(summary.body.finance, null);
    const [foreign, wrong] = [await get(`/cc/events/${theirs.eventId}/summary`), await get('/cc/events/does-not-exist/summary')];
    assert.deepEqual([foreign.status, foreign.body], [404, wrong.body]);
  });

  test('the member record and the overview show nothing of the other partner', async () => {
    assert.equal((await get(`/cc/people/members/${theirs.userId}`)).status, 403);
    assert.doesNotMatch(JSON.stringify((await get('/cc/overview')).body), new RegExp(theirs.reference));
  });

  test('Enhakkore’s own events team still sees everyone', async () => {
    for (const row of [mine, theirs]) assert.equal((await get(`/cc/registrations?q=${row.reference}`, team.token)).body.total, 1);
    assert.equal((await get(`/cc/events/${theirs.eventId}/summary`, team.token)).status, 200);
  });
});

describe('acting', () => {
  test('nothing that moves money or closes tickets, not even on the partner’s own event', async () => {
    const before = [await reg(mine.id), await reg(theirs.id)];
    for (const row of [mine, theirs]) {
      assert.equal((await post(`/cc/registrations/${row.id}/payments`, { amount: 1, currency: 'TZS', method: 'CASH', reference: `X${uniq()}`, note: 'Paid at the desk today' })).status, 403);
      for (const status of ['CONFIRMED', 'CANCELLED']) assert.equal((await post(`/cc/registrations/${row.id}/status`, { status, reason: 'Sample reason here' })).status, 403);
    }
    assert.deepEqual([await reg(mine.id), await reg(theirs.id)], before, 'nothing changed');
  });

  test('checking people in: the own event only, and a wrong and a foreign reference read the same', async () => {
    await prisma.eventRegistration.updateMany({ where: { id: { in: [mine.id, theirs.id] } }, data: { status: 'CONFIRMED' } });
    const checkIn = (reference: string) => post('/cc/registrations/check-in', { reference, count: 1 });
    const [foreign, wrong] = [await checkIn(theirs.reference), await checkIn('EV-NOTHING')];
    assert.deepEqual([foreign.status, foreign.body], [404, wrong.body]);
    assert.equal((await reg(theirs.id)).checkedInCount, 0);
    const done = await checkIn(mine.reference);
    assert.equal(done.status, 200);
    assert.doesNotMatch(JSON.stringify(done.body), /Team note/);
    assert.equal((await reg(mine.id)).checkedInCount, 1);
  });

  test('an event given to someone else is lost at once; a partner who is also staff has the full view', async () => {
    await prisma.event.update({ where: { id: mine.eventId }, data: { managerId: other.id } });
    assert.equal((await get('/cc/registrations')).body.total, 0);
    assert.equal((await get('/cc/registrations', other.token)).body.total, 2);
    const role = await prisma.adminRole.create({ data: { name: `tk-staff-${uniq()}`, permissions: JSON.stringify(['events.view']) } });
    await prisma.userAdminRole.create({ data: { userId: own.id, roleId: role.id } });
    assert.equal((await get(`/cc/registrations?q=${mine.reference}`)).body.total, 1);
  });
});
