import assert from 'node:assert/strict';
import { ACCOUNTS, DEMO_PASSWORD, invitationLinkFor, prisma, startApi } from './helpers';

/** Shared set-up for the tests of event tickets and of who may see them. */

export const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export interface Staff { id: string; token: string }
export type TicketDesk = Awaited<ReturnType<typeof openTicketDesk>>;

/** One ticket purchase, by id or reference. */
export const reg = (idOrReference: string) => prisma.eventRegistration.findFirstOrThrow({ where: { OR: [{ id: idOrReference }, { reference: idOrReference }] }, include: { ticket: true, event: true } });

export async function openTicketDesk() {
  const api = await startApi();
  const owner = await api.login(ACCOUNTS.admin);
  const step = await api.request('POST', '/auth/reauth', { token: owner, body: { password: DEMO_PASSWORD } });
  assert.equal(step.status, 200);

  async function staffWith(prefix: string, permissions: string[]): Promise<Staff> {
    const role = await prisma.adminRole.create({ data: { name: `${prefix}-${uniq()}`, permissions: JSON.stringify(permissions) } });
    const email = `${prefix}-${uniq()}@test.local`;
    const created = await api.request('POST', '/cc/people/staff', { token: owner, headers: { 'X-Reauth': step.body.reauthToken }, body: { email, name: `Staff ${prefix}`, roleId: role.id } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const password = await api.acceptInvite(invitationLinkFor(email));
    return { id: created.body.id as string, token: await api.login(email, password) };
  }

  /** A partner account: its role reaches only its own listings. */
  async function partner(prefix: string, permissions = ['events.view', 'events.edit', 'events.publish', 'finance.view', 'finance.create', 'members.view', 'bookings.edit']): Promise<Staff> {
    const staff = await staffWith(prefix, permissions);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: staff.id } });
    await prisma.adminRole.update({ where: { id: user.adminRoleId! }, data: { scope: 'OWN' } });
    return staff;
  }

  async function event({ price = 10_000, managerId }: { price?: number; managerId?: string } = {}) {
    const start = new Date(Date.now() + 30 * 86_400_000);
    return prisma.event.create({
      data: {
        slug: `tk-${uniq()}`, title: `Sample ticket event ${uniq()}`, summary: 'A sample event', description: 'A sample event for the tests', startsAt: start, endsAt: new Date(start.getTime() + 3 * 3_600_000), status: 'PUBLISHED', managerId: managerId ?? null,
        tickets: { create: { name: 'Standard', price, currency: 'TZS', capacity: null } },
      },
      include: { tickets: true },
    });
  }

  async function buy(on: Awaited<ReturnType<typeof event>>, quantity: number, over: { member?: Awaited<ReturnType<typeof api.register>> } = {}) {
    const member = over.member ?? (await api.register('tk'));
    const phone = `+2557${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const r = await api.request('POST', `/community/events/${on.slug}/register`, { token: member.token, body: { ticketId: on.tickets[0]!.id, quantity, name: 'Sample Holder', phone } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return { member, id: (await reg(r.body.reference)).id, reference: r.body.reference as string };
  }

  /** An application for one place on a trip of its own, with part of the price recorded by the owner. */
  async function paidBooking({ price, paid }: { price: number; paid: number }) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = await prisma.trip.findUniqueOrThrow({ where: { slug: 'arusha-escape' } });
    void _id; void _c; void _u;
    const trip = await prisma.trip.create({ data: { ...copy, slug: `tk-trip-${uniq()}`, title: `Sample trip ${uniq()}`, currency: 'TZS', basePrice: price, depositAmount: null, priceTiers: '[]' } });
    const start = new Date(Date.now() + 90 * 86_400_000);
    const departure = await prisma.tripDate.create({ data: { tripId: trip.id, startDate: start, endDate: new Date(start.getTime() + 3 * 86_400_000), capacity: 30, seatsBooked: 0, status: 'OPEN' } });
    const member = await api.register('tk-trip');
    const r = await api.request('POST', '/community/trips/apply', { token: member.token, body: { departureId: departure.id, travellers: [{ fullName: 'Sample Traveller' }], contactPhone: '+255 700 333 888' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const booking = await prisma.booking.findUniqueOrThrow({ where: { reference: r.body.reference as string } });
    const pay = await api.request('POST', `/cc/applications/${booking.id}/payments`, { token: owner, body: { amount: paid, currency: 'TZS', method: 'MOBILE_MONEY', reference: `IN${uniq()}` } });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));
    return { member, booking };
  }

  return { api, owner, staffWith, partner, event, buy, paidBooking };
}
