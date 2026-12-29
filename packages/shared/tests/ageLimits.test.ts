import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityMinAge, ageLimitOf, isAdultsOnlyCategory, stricterAgeLimit } from '../src/hosting';

test('the age limit of an activity is read from its own words, and other numbers are not', () => {
  for (const [text, age] of [['Age: 18+', 18], ['Beginners welcome\nAge: 21+ only', 21], ['18+ only', 18], ['18+', 18], ['Adults 18+', 18], ['Adults only (21+)', 21], ['Ages 16 +', 16], ['Beginners, 18+ only', 18], ['Groups of 10+ people', 0], ['10+ km runners', 0], ['Everyone', 0], [null, 0]] as const) {
    assert.equal(activityMinAge(text), age, String(text));
  }
  assert.equal(activityMinAge('Everyone', { kind: 'ACTIVITY', slug: 'house-parties' }), 18);
});

test('the stricter of two limits counts', () => {
  assert.equal(ageLimitOf('21+ only'), 21);
  assert.equal(stricterAgeLimit('16+', '18+'), '18+');
  assert.equal(stricterAgeLimit('21+ only', '18+'), '21+ only');
  assert.equal(stricterAgeLimit('', null), null);
});

test('parties and nights out are for adults under every name; ordinary social sections are not', () => {
  for (const slug of ['parties', 'nightlife', 'house-parties', 'beach-parties', 'club-nights', 'lounges', 'karaoke-nights']) assert.ok(isAdultsOnlyCategory({ kind: 'ACTIVITY', slug }), slug);
  for (const slug of ['brunches', 'game-nights', 'social-meetups', 'basketball', 'sports-clubs']) assert.ok(!isAdultsOnlyCategory({ kind: 'ACTIVITY', slug }), slug);
  assert.ok(!isAdultsOnlyCategory({ kind: 'PLACE', slug: 'nightlife' }));
});
