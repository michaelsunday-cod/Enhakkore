import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prisma, startApi, type Api } from './helpers';

/** A repeat of the same request is answered with the first one. A different request never is. */
let api: Api;
before(async () => { api = await startApi(); });
after(async () => api.close());

test('two private trips asked for within minutes are both kept; the same one sent twice is not doubled', async () => {
  const { token, id } = await api.register('repeat');
  const body = (over: object = {}) => ({ type: 'PRIVATE_TRIP', subjectTitle: 'Serengeti', name: 'Neema Test', phone: '+255 700 000 778', email: 'neema@test.local', startDate: '', people: 2, message: 'Private trip request: Serengeti', details: { Destination: 'Serengeti', Style: 'COMFORT' }, ...over });
  const send = (over?: object) => api.request('POST', '/community/enquiries', { token, body: body(over) });

  const first = await send();
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const again = await send();
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(again.body.reference, first.body.reference);

  const other = await send({ subjectTitle: 'Zanzibar', message: 'Private trip request: Zanzibar', details: { Destination: 'Zanzibar', Style: 'COMFORT' } });
  assert.equal(other.status, 201, JSON.stringify(other.body));
  const month = await send({ details: { Destination: 'Serengeti', Style: 'COMFORT', 'Preferred month': 'March 2027' } });
  assert.equal(month.status, 201, JSON.stringify(month.body));
  const people = await send({ people: 6 });
  assert.equal(people.status, 201, JSON.stringify(people.body));

  assert.equal(await prisma.enquiry.count({ where: { userId: id } }), 4);
});
