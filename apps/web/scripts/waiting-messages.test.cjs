/* A message still waiting to be sent belongs to the member who wrote it: nobody else on the browser sees or sends it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const src = (file) => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
function load(file, requires) {
  const mod = { exports: {} };
  const js = ts.transpileModule(src(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (name) => requires[name]);
  return mod.exports;
}

/** Just enough of React to run one hook: state, refs, and effects that run again when what they depend on changes. */
function hooks() {
  const slots = []; let at = 0; let due = [];
  const changed = (a, b) => !a || !b || a.some((x, i) => x !== b[i]);
  const React = {
    useRef: (v) => (slots[at] ??= { current: v }, slots[at++]),
    useState: (v) => { const i = at++; slots[i] ??= { v }; return [slots[i].v, (next) => { slots[i].v = next; }]; },
    useCallback: (fn, deps) => { const i = at++; if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { fn, deps }; return slots[i].fn; },
    useEffect: (fn, deps) => { const i = at++; if (!slots[i] || changed(slots[i].deps, deps)) { const old = slots[i]; slots[i] = { deps }; due.push(() => { old?.stop?.(); slots[i].stop = fn(); }); } },
  };
  return { React, render: (run) => { at = 0; due = []; const out = run(); due.forEach((f) => f()); at = 0; due = []; return out; } };
}

async function browser(run) {
  const store = Object.create({ getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } });
  const b = { store, token: null, member: null, sent: [], offline: false };
  global.window = { localStorage: store, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {}, setTimeout: () => 0, clearTimeout: () => {} };
  const { clearLeftBehind, outboxKey } = load('lib/leftBehind.ts', { './exploreFilters': { RECENT_KEY: 'recent' } });
  const same = load('lib/sameMember.ts', {});
  b.signIn = (id) => { b.token = `token-${id}`; b.member = { id }; store[same.USER_CACHE_KEY] = JSON.stringify({ user: { id }, key: same.tokenKey(b.token) }); };
  b.signOut = () => { b.token = null; b.member = null; delete store[same.USER_CACHE_KEY]; clearLeftBehind(); };
  b.waiting = () => Object.keys(store).filter((k) => k.startsWith('enh.outbox.'));
  class ApiError extends Error {}
  b.open = (conversation) => {
    const h = hooks();
    const { useOutbox } = load('lib/useOutbox.ts', { react: h.React, './api': { ApiError, getToken: () => b.token }, './leftBehind': { outboxKey }, './sameMember': same, './session': { useSession: () => ({ user: b.member }) } });
    const post = async (item) => { if (b.offline) throw new Error('offline'); if (b.hold) await b.hold; b.sent.push(`${b.token}: ${item.body}`); return { id: 'x' }; };
    return () => h.render(() => useOutbox(conversation, post, () => {}));
  };
  try { await run(b); } finally { delete global.window; }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const say = (body) => ({ body, kind: 'TEXT', attachments: [] });

test('signing out clears what was waiting, and the next member never sends it', () => browser(async (b) => {
  b.signIn('ana'); b.offline = true;
  const ana = b.open('chat:1'); ana();
  ana().enqueue(say('mine'));
  await settle();
  assert.equal(b.waiting().length, 1, 'kept for Ana while the connection is away');
  b.signOut();
  assert.deepEqual(b.waiting(), []);
  b.signIn('ben'); b.offline = false;
  const ben = b.open('chat:1'); ben(); await settle();
  assert.deepEqual([ben().items, b.sent], [[], []]);
}));

test('a copy left by another member, or from before copies had an owner, is neither shown nor sent', () => browser(async (b) => {
  const item = JSON.stringify([{ clientId: 'c1', body: 'not yours', kind: 'TEXT', attachments: [], createdAt: '', status: 'sending' }]);
  b.store['enh.outbox.chat:1'] = item; b.store['enh.outbox.ana.chat:1'] = item;
  b.signIn('ben');
  const ben = b.open('chat:1'); ben(); await settle();
  assert.deepEqual([ben().items, b.sent], [[], []]);
}));

test('the same member comes back to the chat and it goes, once', () => browser(async (b) => {
  b.signIn('ana'); b.offline = true;
  const first = b.open('chat:1'); first(); first().enqueue(say('hello')); await settle();
  b.offline = false;
  const back = b.open('chat:1'); back(); await settle();
  assert.deepEqual([b.sent, b.waiting()], [['token-ana: hello'], []]);
}));

test('a page still open in another tab never sends under the next member’s name, nor puts the copy back', () => browser(async (b) => {
  b.signIn('ana');
  const ana = b.open('chat:1'); ana();
  let free; b.hold = new Promise((resolve) => { free = resolve; });
  ana().enqueue(say('one')); ana().enqueue(say('two'));
  b.signOut(); b.hold = null;
  const ben = { id: 'ben' }; b.signIn('ben'); b.member = { id: 'ana' }; // this tab still shows Ana
  free(); await settle();
  assert.ok(!b.sent.some((line) => line.includes('two')), ben.id);
  assert.deepEqual(b.waiting(), []);
}));

test('a chat opened in an old tab after someone else signed in elsewhere never sends under their name', () => browser(async (b) => {
  b.signIn('ben'); b.member = { id: 'ana' }; // this tab still shows Ana
  const ana = b.open('chat:1'); ana();
  ana().enqueue(say('from Ana')); await settle();
  assert.deepEqual([b.sent, b.waiting()], [[], []]);
}));

test('typed while the sign-in is still being confirmed: kept, and sent once the member is known', () => browser(async (b) => {
  b.signIn('ana'); const ana = b.member; b.member = null;
  const open = b.open('chat:1'); open();
  open().enqueue(say('early')); await settle();
  assert.equal(b.sent.length, 0);
  b.member = ana; open(); await settle();
  assert.deepEqual([b.sent, b.waiting()], [['token-ana: early'], []]);
}));

test('typed before anyone was known, then a different sign-in: dropped', () => browser(async (b) => {
  b.signIn('ana'); b.member = null;
  const open = b.open('chat:1'); open();
  open().enqueue(say('early')); await settle();
  b.signIn('ben'); open(); await settle();
  assert.deepEqual([b.sent, open().items], [[], []]);
}));
