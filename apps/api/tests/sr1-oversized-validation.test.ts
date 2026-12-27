/**
 * Security Repair 1: oversized validation requests.
 *
 * Zod 3 notices that a list is longer than its `.max()` but still checks every item, so one
 * anonymous 1 MB request to POST /api/nia/ask (a 12-item history field holding ~333,000 empty
 * objects) made ~666,000 validation issues and blocked the server for about a second, with
 * memory climbing past a gigabyte over ten requests. The body guard now turns such bodies away
 * before any route validation runs, validation answers list at most 50 fields, Nia answers
 * "switched off" before reading the question, and broken JSON is a 400 that is never logged.
 *
 * "No Zod work" is measured, not inferred: ZodObject parses are counted while each request runs
 * (the app runs in this process and shares the zod module).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { z } from 'zod';
import { BODY_LIMITS, bodyComplexityProblem } from '../src/middleware/bodyComplexity';
import { MAX_FIELD_ERRORS } from '../src/middleware/error';
import { ACCOUNTS, startApi, type Api } from './helpers';

let api: Api;
let owner: string;
let niaBefore: Record<string, unknown>;

/** The attack body measured in the investigation: about 976 KB, under the 1 MB limit. */
const ATTACK = '{"message":"hi","history":[' + Array(333_000).fill('{}').join(',') + ']}';

// Counts every object check Zod performs while a request is in flight.
const proto = z.ZodObject.prototype as unknown as { _parse: (...args: unknown[]) => unknown };
const realParse = proto._parse;
let objectParses = 0;
proto._parse = function counted(this: unknown, ...args: unknown[]) {
  objectParses += 1;
  return realParse.apply(this, args);
};

async function raw(path: string, body: string, token?: string) {
  const started = performance.now();
  const response = await fetch(api.base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body,
  });
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text), ms: performance.now() - started };
}

async function setNia(enabled: boolean) {
  const result = await api.request('PUT', '/cc/nia', { token: owner, body: { ...niaBefore, enabled, text: true } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
}

before(async () => {
  api = await startApi();
  owner = await api.login(ACCOUNTS.admin);
  const current = await api.request('GET', '/cc/nia', { token: owner });
  const { enabled, text, voice, dailyLimit, categories } = current.body.settings ?? current.body;
  niaBefore = { enabled, text, voice, dailyLimit, categories };
});

after(async () => {
  proto._parse = realParse;
  await api.request('PUT', '/cc/nia', { token: owner, body: niaBefore });
  await api.close();
});

describe('A: anonymous oversized Nia question', () => {
  test('rejected before validation: 413, small answer, no item-by-item checks', async () => {
    await setNia(true);
    objectParses = 0;
    const result = await raw('/nia/ask', ATTACK);
    assert.equal(result.status, 413, result.text.slice(0, 200));
    assert.equal(result.json.error.code, 'request_too_complex');
    assert.ok(result.text.length < 300, `answer is small (${result.text.length} bytes)`);
    assert.equal(objectParses, 0, 'Zod never ran');
  });

  test('also while Nia is switched off; and switched off answers before reading the question', async () => {
    await setNia(false);
    try {
      objectParses = 0;
      const attack = await raw('/nia/ask', ATTACK);
      assert.equal(attack.status, 413);
      assert.equal(objectParses, 0);
      // A question that passes the guard: switched off is answered first, with no validation.
      const small = await raw('/nia/ask', JSON.stringify({ message: 'hi', history: Array(12).fill({ role: 'USER', content: 'x' }) }));
      assert.equal(small.status, 503);
      assert.equal(small.json.error.code, 'nia_disabled');
      assert.equal(objectParses, 0, 'no validation for a switched-off Nia');
    } finally {
      await setNia(true);
    }
  });

  test('ten in a row stay fast and the API keeps answering', async () => {
    objectParses = 0;
    const started = performance.now();
    for (let i = 0; i < 10; i += 1) assert.equal((await raw('/nia/ask', ATTACK)).status, 413);
    const total = performance.now() - started;
    assert.equal(objectParses, 0);
    // Before the guard each request alone held the server for 0.7–1.1 s of validation.
    assert.ok(total < 5000, `ten requests in ${Math.round(total)} ms`);
    const health = await fetch(api.base + '/nia/config');
    assert.equal(health.status, 200);
  });
});

describe('B: ordinary Nia question', () => {
  test('a 12-item history is still answered', async () => {
    await setNia(true);
    const result = await raw('/nia/ask', JSON.stringify({ message: 'find jogging groups please', history: Array(12).fill({ role: 'USER', content: 'hello' }) }));
    assert.equal(result.status, 200, result.text.slice(0, 300));
    assert.equal(typeof result.json.reply, 'string');
  });
});

describe('C: members-only list endpoint (POST /me/notifications/read, ids max 200)', () => {
  const ids = (n: number) => JSON.stringify({ ids: Array.from({ length: n }, (_, i) => `n${i}`) });

  test('signed out: a normal body is still refused (401); an oversized one is refused (413), never accepted', async () => {
    assert.equal((await raw('/me/notifications/read', ids(3))).status, 401);
    const oversized = await raw('/me/notifications/read', ids(100_000));
    assert.equal(oversized.status, 413);
  });

  test('signed in: oversized refused before validation; 200 ids accepted; 201 ids a normal validation error', async () => {
    const member = await api.register('sr1c');
    objectParses = 0;
    const oversized = await raw('/me/notifications/read', ids(100_000), member.token);
    assert.equal(oversized.status, 413);
    assert.equal(objectParses, 0, 'Zod never ran');
    assert.equal((await raw('/me/notifications/read', ids(200), member.token)).status, 200);
    const over = await raw('/me/notifications/read', ids(201), member.token);
    assert.equal(over.status, 422);
    assert.ok(over.json.error.fields.ids);
  });
});

describe('D: nesting, wide objects, value budget, malformed input', () => {
  test('too deep, too wide, or too many values in all: 413 and no validation', async () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 40; i += 1) deep = { a: deep };
    const veryDeep = '{"message":"hi","x":' + '['.repeat(200_000) + ']'.repeat(200_000) + '}';
    const wide = Object.fromEntries(Array.from({ length: 6_000 }, (_, i) => [`k${i}`, 1]));
    // Ten lists each under the per-list limit, 30,000 values in all (the itinerary pattern).
    const many = { message: 'hi', history: Array.from({ length: 10 }, () => Array(3_000).fill(0)) };
    for (const body of [JSON.stringify({ message: 'hi', x: deep }), veryDeep, JSON.stringify({ message: 'hi', x: wide }), JSON.stringify(many)]) {
      objectParses = 0;
      const result = await raw('/nia/ask', body);
      assert.equal(result.status, 413, result.text.slice(0, 200));
      assert.equal(objectParses, 0);
    }
  });

  test('the guard reports which limit, and stops at the first one', () => {
    assert.equal(bodyComplexityProblem({ a: Array(BODY_LIMITS.maxArrayLength + 1).fill(0) }), 'maxArrayLength');
    assert.equal(bodyComplexityProblem(Object.fromEntries(Array.from({ length: BODY_LIMITS.maxObjectKeys + 1 }, (_, i) => [String(i), 0]))), 'maxObjectKeys');
    let deep: unknown = 0;
    for (let i = 0; i < BODY_LIMITS.maxDepth; i += 1) deep = [deep];
    assert.equal(bodyComplexityProblem(deep), null, 'exactly the depth limit is fine');
    assert.equal(bodyComplexityProblem([deep]), 'maxDepth');
    assert.equal(bodyComplexityProblem(Array.from({ length: 5 }, () => Array(4_500).fill(0))), 'maxValues');
    for (const scalar of [null, undefined, 'text', 5, true]) assert.equal(bodyComplexityProblem(scalar), null);
  });

  test('broken JSON, bodies over 1 MB and too many form fields: brief 400/413, not a server error, and the body is never logged', async () => {
    const logged: string[] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
    try {
      for (const body of ['{bad', '[[[[', '"just a string"']) {
        const result = await raw('/nia/ask', body);
        assert.equal(result.status, 400, `${body}: ${result.text}`);
        assert.equal(result.json.error.code, 'bad_request');
      }
      const huge = await raw('/nia/ask', JSON.stringify({ message: 'x'.repeat(1_100_000) }));
      assert.equal(huge.status, 413);
      assert.equal(huge.json.error.code, 'request_too_large');
      // A form-encoded body over the parser's 1,000-field limit.
      const form = await fetch(api.base + '/nia/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: Array.from({ length: 1_500 }, (_, i) => `f${i}=1`).join('&'),
      });
      assert.equal(form.status, 413);
      assert.equal(((await form.json()) as { error: { code: string } }).error.code, 'request_too_large');
    } finally {
      console.error = realError;
    }
    assert.deepEqual(logged, [], 'nothing logged');
  });
});

describe('E: ordinary validation answers', () => {
  test('an empty question still gets its field message, with nothing omitted', async () => {
    const result = await raw('/nia/ask', JSON.stringify({ message: '' }));
    assert.equal(result.status, 422);
    assert.equal(result.json.error.code, 'validation_error');
    assert.equal(result.json.error.fields.message, 'Ask Nia something.');
    assert.equal(result.json.error.omittedIssues, undefined);
  });

  test(`a body inside the guard with thousands of problems lists ${MAX_FIELD_ERRORS} fields and counts the rest`, async () => {
    const member = await api.register('sr1e');
    const result = await raw('/me/notifications/read', JSON.stringify({ ids: Array(4_000).fill(0) }), member.token);
    assert.equal(result.status, 422);
    assert.equal(Object.keys(result.json.error.fields).length, MAX_FIELD_ERRORS);
    assert.ok(result.json.error.omittedIssues > 3_000, `omitted ${result.json.error.omittedIssues}`);
    assert.ok(result.text.length < 5_000, `answer ${result.text.length} bytes`);
  });
});

describe('F: the largest legitimate bodies still pass', () => {
  test('ticket scanner offline sync with its maximum 2,000 scans passes the guard and validation', async () => {
    const scans = Array.from({ length: 2_000 }, (_, i) => ({ code: `ENH1-${String(i).padStart(8, '0')}`, scannedAt: new Date().toISOString() }));
    const result = await raw('/passes/offline-sync', JSON.stringify({ listingType: 'ACTIVITY', listingId: 'no-such-activity', scans }), owner);
    // Past the guard and validation: the owner may scan any listing, so every scan is checked
    // (none of these codes exists).
    assert.equal(result.status, 200, result.text.slice(0, 200));
    assert.equal(result.json.results.length, 2_000);
    assert.ok(result.json.results.every((r: { result: string }) => r.result === 'NOT_FOUND'));
  });

  test('realistic largest shapes are within every limit', () => {
    const scanSync = { listingType: 'ACTIVITY', listingId: 'x', scans: Array.from({ length: 2_000 }, () => ({ code: 'c', scannedAt: 't' })) };
    const itinerary = Array.from({ length: 60 }, (_, d) => ({ dayNumber: d + 1, title: 'Day', activities: Array(20).fill('a'), meals: Array(6).fill('m') }));
    const trip = { title: 't', itinerary, departures: Array.from({ length: 100 }, () => ({ startDate: 's', endDate: 'e', capacity: 20 })), gallery: Array(12).fill('u'), tags: Array(10).fill('t') };
    const draft = { optionKey: 'k', destination: 'EVENT', data: { details: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`f${i}`, { a: [1, 2, { b: 'c' }] }])) } };
    for (const body of [scanSync, trip, draft]) assert.equal(bodyComplexityProblem(body), null);
  });
});
