/* An invitation link opens its card first, and the pages the card links to are not sent round in a circle. */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const read = (...p) => readFileSync(join(__dirname, '..', ...p), 'utf8');

test('older links with a code go to the card, except once it has been seen', () => {
  const config = read('next.config.ts');
  for (const page of ['/experiences/communities/:slug', '/experiences/gaming/groups/:slug', '/experiences/nightlife/:slug']) assert.ok(config.includes(`['${page}'`), page);
  assert.match(config, /missing: \[\{ type: 'query' as const, key: 'seen' \}\]/);
});

test('the card is open to people without an account and is never listed by search engines', () => {
  assert.match(read('src/components/auth/OnboardingGate.tsx'), /\(welcome\|invite\|/);
  assert.match(read('src/app/invite/[kind]/[slug]/page.tsx'), /robots: \{ index: false, follow: false \}/);
});

test('joining without an account creates one and comes back to the invitation', () => {
  const card = read('src/components/invite/Invitation.tsx');
  assert.match(card, /\/join\?next=\$\{encodeURIComponent\(here\)\}/);
  assert.match(card, /Create an account to join/);
});

test('the tab icon list holds only the owner\'s own icon', () => {
  assert.doesNotMatch(read('src/app/layout.tsx'), /enhakkore-icon-192/);
});
