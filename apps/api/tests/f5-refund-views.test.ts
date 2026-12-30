import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Desk, WHY, assertBooksAgree, figures, lines, openDesk } from './moneyOwed';

/**
 * F5 (owner decision, 30 Dec): two views of a refund, with different meanings.
 *  - Money owed back (`returns`): only what is still outstanding: to be sent, or sent and being checked.
 *  - My trip payments (`paid`): the history of transactions, refunds included, each as it stands.
 * A refund still being checked is never shown as completed; a completed one is never shown as owed.
 * Each refund line appears once, and the figures agree with the books (Repair 2's money owed back).
 */

let desk: Desk;
before(async () => {
  desk = await openDesk();
});
after(async () => {
  try {
    await assertBooksAgree();
  } finally {
    await desk.api.close();
  }
});

type Paid = { id: string; bookingReference: string; kind: string; amount: number; status: string };
type Back = { bookingReference: string; owed: number; checking: number; returned: number; kept: number; label: string };

async function views(token: string, reference: string) {
  const body = (await desk.api.request('GET', '/account/payments', { token })).body as { paid: Paid[]; returns: Back[] };
  const mine = body.paid.filter((row) => row.bookingReference === reference);
  return {
    payments: mine.filter((row) => row.kind !== 'Refund'),
    refunds: mine.filter((row) => row.kind === 'Refund').map((row) => [row.amount, row.status]).sort((a, b) => Number(a[0]) - Number(b[0])),
    owedBack: body.returns.filter((row) => row.bookingReference === reference),
    raw: JSON.stringify(body),
  };
}

describe('F5: money owed back and My trip payments', () => {
  test('a part refund still being checked: owed back shows it as being checked, never as returned; the history says Being checked', async () => {
    const { booking, member } = await desk.paidBooking();
    await desk.decide(desk.ann, booking.id, 'cancel');
    assert.equal((await desk.refund(desk.ann, booking.id, 60_000)).status, 200);
    const v = await views(member.token, booking.reference);
    assert.equal(v.owedBack.length, 1);
    assert.deepEqual([v.owedBack[0]!.owed, v.owedBack[0]!.checking, v.owedBack[0]!.returned], [40_000, 60_000, 0]);
    assert.doesNotMatch(v.owedBack[0]!.label, /returned/i);
    assert.deepEqual(v.refunds, [[60_000, 'Being checked']]);
    assert.ok(!v.raw.includes(WHY), 'the team’s reason stays with the team');
  });

  test('a part refund checked: it leaves money owed back (only the rest is owed) and the history says Refunded', async () => {
    const { booking, member } = await desk.paidBooking();
    await desk.decide(desk.ann, booking.id, 'cancel');
    await desk.refund(desk.ann, booking.id, 60_000);
    const [line] = await lines(booking.id);
    assert.equal((await desk.verify(desk.ben, line!.id)).status, 200);
    const v = await views(member.token, booking.reference);
    assert.deepEqual(v.owedBack.map((row) => [row.owed, row.checking, row.returned]), [[40_000, 0, 0]]);
    assert.match(v.owedBack[0]!.label, /40,000 is owed back to you/);
    assert.deepEqual(v.refunds, [[60_000, 'Refunded']]);
  });

  test('a full refund in two parts, both checked: nothing is left owed back, the history has both, and nothing is counted twice', async () => {
    const { booking, member } = await desk.paidBooking();
    const before = await views(member.token, booking.reference);
    await desk.decide(desk.ann, booking.id, 'cancel');
    await desk.refund(desk.ann, booking.id, 60_000);
    await desk.refund(desk.ann, booking.id, 40_000);
    for (const line of await lines(booking.id)) assert.equal((await desk.verify(desk.ben, line.id)).status, 200);
    assert.deepEqual(await figures(booking.id), { held: 0, due: 100_000, recorded: 100_000, verified: 100_000, kept: 0, done: true });
    const v = await views(member.token, booking.reference);
    assert.deepEqual(v.owedBack, [], 'a completed refund is not shown as owed');
    assert.deepEqual(v.refunds, [[40_000, 'Refunded'], [60_000, 'Refunded']]);
    const sum = v.refunds.reduce((total, [amount]) => total + Number(amount), 0);
    assert.equal(sum, 100_000, 'the refund rows add up to what the books verified, once');
    assert.equal(v.payments.length, before.payments.length, 'the payment in is still one row, not repeated');
  });

  test('a full refund recorded and not yet checked is outstanding, not completed', async () => {
    const { booking, member } = await desk.paidBooking();
    await desk.decide(desk.ann, booking.id, 'cancel');
    await desk.refund(desk.ann, booking.id, 100_000);
    const v = await views(member.token, booking.reference);
    assert.deepEqual(v.owedBack.map((row) => [row.owed, row.checking, row.returned]), [[0, 100_000, 0]]);
    assert.deepEqual(v.refunds, [[100_000, 'Being checked']]);
    assert.ok(!v.refunds.some(([, status]) => status === 'Refunded'));
  });

  test('a refund that was refused is not in the history, and the money is owed again', async () => {
    const { booking, member } = await desk.paidBooking();
    await desk.decide(desk.ann, booking.id, 'cancel');
    await desk.refund(desk.ann, booking.id, 100_000);
    const [line] = await lines(booking.id);
    assert.equal((await desk.reject(desk.ben, line!.id, 'The number was wrong, nothing arrived')).status, 200);
    const v = await views(member.token, booking.reference);
    assert.deepEqual(v.refunds, []);
    assert.deepEqual(v.owedBack.map((row) => [row.owed, row.checking]), [[100_000, 0]]);
  });

  test('another traveller sees none of it', async () => {
    const { booking } = await desk.paidBooking();
    await desk.decide(desk.ann, booking.id, 'cancel');
    await desk.refund(desk.ann, booking.id, 50_000);
    const stranger = await desk.api.register('f5-other');
    const v = await views(stranger.token, booking.reference);
    assert.deepEqual([v.refunds, v.owedBack, v.payments], [[], [], []]);
  });
});
