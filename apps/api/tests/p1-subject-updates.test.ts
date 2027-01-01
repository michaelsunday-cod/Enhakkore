import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ACCOUNTS, prisma } from './helpers';
import { harness, type Harness, type Member } from './p1-child-helpers';

/**
 * GET /experience-chats/subject/updates (an event page's Updates tab) names the organiser of every
 * announcement to everyone taking part, whatever anyone's age: events are open to every age together
 * (docs/nearby/AGE_SAFETY_POLICY.md, rule 4). Nothing in it gives away an age.
 */
let h: Harness;
let admin = '';
const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function eventWith(organiser: Member, attendees: Member[]) {
  const event = await prisma.event.create({
    data: { slug: `p1-upd-${uniq()}`, title: 'P1 updates event', description: 'x', startsAt: new Date(Date.now() + 700 * 86_400_000), status: 'PUBLISHED', managerId: organiser.id, createdById: organiser.id, registrationMode: 'ENHAKKORE', chatEnabled: true },
  });
  for (const a of attendees) {
    await prisma.eventRegistration.create({ data: { reference: `EVT-${uniq().toUpperCase()}`.slice(0, 16), eventId: event.id, userId: a.id, name: a.name, phone: `+2557160${String(Math.floor(Math.random() * 90000) + 10000)}`, status: 'CONFIRMED' } });
  }
  const opened = await h.api.request('POST', '/experience-chats/open', { token: organiser.token, body: { subjectType: 'EVENT', subjectId: event.id } });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const sent = await h.api.request('POST', `/experience-chats/${opened.body.id}/messages`, { token: organiser.token, body: { kind: 'ANNOUNCEMENT', body: 'Doors open at 6pm.' } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  return event.id;
}

const updates = (token: string, eventId: string) => h.api.request('GET', `/experience-chats/subject/updates?type=EVENT&id=${eventId}`, { token });

function assertNamed(body: any, organiser: Member, label: string) {
  assert.equal(body.items.length, 1, label);
  const item = body.items[0];
  assert.equal(item.author.id, organiser.id, `${label}: named`);
  assert.equal(item.author.name, `@${organiser.username}`);
  assert.equal(item.author.isOrganizer, true);
  assert.ok(!item.author.anonymous);
  assert.doesNotMatch(JSON.stringify(body), /dateOfBirth|ageGroup|ageCategory|isMinor|under-?1[68]/i, `${label}: no age`);
}

before(async () => {
  h = await harness('su');
  admin = await h.api.login(ACCOUNTS.admin);
});
after(async () => {
  await h.close();
});

describe('/subject/updates: the organiser is named to everyone taking part', () => {
  for (const [label, organiserAge] of [['an adult', 30], ['a young', 15]] as const) {
    test(`${label} organiser is named to attendees of every age, to themselves and to staff`, async () => {
      const organiser = await h.member('suo', organiserAge);
      const kid = await h.member('suk', 14);
      const adult = await h.member('sua', 25);
      await prisma.user.update({ where: { id: adult.id }, data: { ageCategoryChangedAt: new Date() } }); // a corrected date of birth pauses Nearby only
      const eventId = await eventWith(organiser, [kid, adult]);
      for (const [who, token] of [['young attendee', kid.token], ['adult attendee', adult.token], ['organiser', organiser.token], ['staff', admin]] as const) {
        assertNamed((await updates(token, eventId)).body, organiser, who);
      }
    });
  }

  test('people not taking part still get nothing (403)', async () => {
    const organiser = await h.member('suz', 30);
    const outsider = await h.member('suq', 30);
    const eventId = await eventWith(organiser, []);
    const r = await updates(outsider.token, eventId);
    assert.ok([403, 404].includes(r.status), JSON.stringify(r.body));
    assert.ok(!JSON.stringify(r.body).includes(organiser.username));
  });
});
