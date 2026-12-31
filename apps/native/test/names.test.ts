/* Usernames are shown without "@" (owner, 31 December 2026). */
import { plainName, plainNames } from '../src/core/names';

test('a username the server wrote as "@amina" is shown as "amina", wherever it sits', () => {
  const answer = { host: '@amina', items: [{ name: '@juma.k', body: '@juma.k hello', author: { name: '@neema_1' } }], lastMessage: { author: '@amina', preview: '@amina said' } };
  expect(plainNames(answer)).toEqual({ host: 'amina', items: [{ name: 'juma.k', body: '@juma.k hello', author: { name: 'neema_1' } }], lastMessage: { author: 'amina', preview: '@amina said' } });
});

test('what people write, addresses and links are left as they are', () => {
  const answer = { title: '@home party', caption: '@amina', email: 'a@b.test', name: 'Amina @ work', label: '@two words', url: 'https://x.test/@amina', none: null, n: 3 };
  expect(plainNames({ ...answer })).toEqual(answer);
  expect(plainNames(null)).toBeNull();
  expect(plainNames('@amina')).toBe('@amina');
  expect(plainName('@')).toBe('@');
});
