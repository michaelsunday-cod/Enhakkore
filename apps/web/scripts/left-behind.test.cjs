/* On a shared computer the next person must not see what the last member was writing or searching for. */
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

test('the unfinished listing and the recent searches go, everything else stays, and open pages are told', () => {
  const { RECENT_KEY } = load('lib/exploreFilters.ts', {});
  const { clearLeftBehind, LISTING_KEY, LEFT_BEHIND_CLEARED } = load('lib/leftBehind.ts', { './exploreFilters': { RECENT_KEY } });
  const kept = new Map([[LISTING_KEY, '{"f":{"title":"Mine"}}'], [RECENT_KEY, '["beach"]'], ['enhakkore.theme', 'dark']]);
  const told = [];
  global.window = { localStorage: { removeItem: (k) => kept.delete(k) }, dispatchEvent: (e) => told.push(e.type) };
  try { clearLeftBehind(); } finally { delete global.window; }
  assert.deepEqual([...kept.keys()], ['enhakkore.theme']);
  assert.deepEqual(told, [LEFT_BEHIND_CLEARED]);
});

test('the saved meeting places, the copy of the drafts list and the pages searched for go too', () => {
  const { RECENT_KEY } = load('lib/exploreFilters.ts', {});
  const { clearLeftBehind } = load('lib/leftBehind.ts', { './exploreFilters': { RECENT_KEY } });
  const gone = ['enh.host.places', 'enh:c:host-drafts:member-1', 'enh:c:host-drafts:member-2', 'enh:c:xp-explore:tab=events&country=TZ&q=private+party', 'enh:c:xp-places:country=TZ&q=clinic&pageSize=24', 'enh:c:voting:q=my+school'];
  // Public lists without a search stay, so pages still open at once for the next person.
  const stays = ['enhakkore.theme', 'enh:c:countries', 'enh:c:host-countries', 'enh:c:xp-explore:tab=events&country=TZ', 'enh:c:xp-places:country=TZ&pageSize=24', 'enh:c:voting:'];
  const store = Object.create({ removeItem(k) { delete this[k]; } });
  for (const k of [...gone, ...stays]) store[k] = '{}';
  global.window = { localStorage: store, dispatchEvent: () => true };
  try { clearLeftBehind(); } finally { delete global.window; }
  assert.deepEqual(Object.keys(store).sort(), [...stays].sort());
});

test('the saved copies of the admin pages go when a staff member signs out', () => {
  const { RECENT_KEY } = load('lib/exploreFilters.ts', {});
  const { clearLeftBehind } = load('lib/leftBehind.ts', { './exploreFilters': { RECENT_KEY } });
  const gone = ['enh:c:adm:/cc/age-reviews?status=PENDING', 'enh:c:adm:/cc/registrations?pageSize=50', 'enh:c:adm:/cc/moderation/queue', 'enh:c:adm:/cc/refunds-due/refund-1'];
  const store = Object.create({ removeItem(k) { delete this[k]; } });
  for (const k of [...gone, 'enh:c:countries']) store[k] = '{}';
  global.window = { localStorage: store, dispatchEvent: () => true };
  try { clearLeftBehind(); } finally { delete global.window; }
  assert.deepEqual(Object.keys(store), ['enh:c:countries']);
  const kit = src('components/admin/kit.tsx');
  assert.match(kit, /if \(mine && getToken\(\) === mine\) writeCache\(`adm:/, 'nor an answer that arrives after sign-out');
});

test('Back after sign-out never shows an admin page the browser kept', () => {
  const shell = src('components/admin/AdminShell.tsx');
  const from = shell.indexOf('const mine = getToken();');
  assert.ok(from > 0);
  const body = ts.transpileModule(`(() => {${shell.slice(from, shell.indexOf('}, [status]);', from))}})()`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const open = () => {
    const heard = {}; const page = { token: 'a', reloads: 0, style: { visibility: '' } };
    const win = { addEventListener: (n, f) => { heard[n] = f; }, removeEventListener: () => {}, location: { reload: () => { page.reloads += 1; } } };
    new Function('window', 'document', 'getToken', body)(win, { documentElement: { style: page.style } }, () => page.token);
    return { page, heard };
  };
  const same = open(); // still signed in: shown again as it was
  same.heard.pagehide({ persisted: true }); assert.equal(same.page.style.visibility, 'hidden');
  same.heard.pageshow({ persisted: true }); assert.deepEqual([same.page.style.visibility, same.page.reloads], ['', 0]);
  for (const token of [null, 'b']) { // signed out, or someone else signed in: stays hidden and loads afresh
    const t = open(); t.heard.pagehide({ persisted: true }); t.page.token = token; t.heard.pageshow({ persisted: true });
    assert.deepEqual([t.page.style.visibility, t.page.reloads], ['hidden', 1]);
  }
});

test('an answer that arrives after sign-out is not saved for the next person', () => {
  const host = src('components/host/HostBuilder.tsx');
  assert.match(host, /import \{[^}]*PLACES_KEY[^}]*\} from '@\/lib\/leftBehind'/);
  assert.match(host, /getToken\(\) === signedInAs\.current\) writeCache\(`host-drafts:/);
  assert.equal(host.match(/writeCache\(`host-drafts:|writeCache\(draftsKey/g).length, 1, 'only through that check');
  assert.match(host, /if \(openedAs\.current && getToken\(\) === openedAs\.current && f\.mode/);
  for (const [file, key] of [['explore/ExploreApp', '`xp-explore:'], ['experiences/ExperiencesApp', 'listKey'], ['voting/VotingDiscovery', '`voting:']]) {
    assert.ok(src(`components/${file}.tsx`).includes(`if (getToken() === mine) writeCache(${key}`), file);
  }
});

test('a listing left open in an old tab is not saved or published once someone else is signed in', () => {
  const { sameMember, tokenKey, USER_CACHE_KEY } = load('lib/sameMember.ts', {});
  const kept = {};
  global.window = { localStorage: { getItem: (k) => kept[k] ?? null } };
  try {
    assert.equal(sameMember('ana', 'token-a', 'token-a'), true, 'the same sign-in');
    assert.equal(sameMember('ana', 'token-a', null), false, 'signed out');
    assert.equal(sameMember('ana', 'token-a', 'token-b'), false, 'someone else, before their details are kept');
    kept[USER_CACHE_KEY] = JSON.stringify({ user: { id: 'ana' }, key: tokenKey('token-a') });
    assert.equal(sameMember('ana', 'token-a', 'token-b'), false, 'someone else, with the first member\'s details still there');
    kept[USER_CACHE_KEY] = JSON.stringify({ user: { id: 'ben' }, key: tokenKey('token-b') });
    assert.equal(sameMember('ana', 'token-a', 'token-b'), false, 'someone else');
    kept[USER_CACHE_KEY] = JSON.stringify({ user: { id: 'ana' }, key: tokenKey('token-c') });
    assert.equal(sameMember('ana', 'token-a', 'token-c'), true, 'the same member after a new password');
  } finally { delete global.window; }

  const host = src('components/host/HostBuilder.tsx');
  const body = (from, to) => host.slice(host.indexOf(from), host.indexOf(to, host.indexOf(from)));
  const persist = body('const persist = useCallback', 'const job =');
  assert.match(persist, /if \(!stillTheirs\(\)\) return setSaved\('idle'\);/, 'nothing is sent to the other account');
  for (const name of ['saveNow', 'publish']) assert.match(body(`async function ${name}() {`, 'try {').slice(0, 260), /if \(!stillTheirs\(\)\) return openAfresh\(\);/, name);
  const writes = host.split('\n').filter((l) => l.includes('writeLocal(LOCAL_KEY, {'));
  assert.equal(writes.length, 2);
  for (const l of writes) assert.match(l, /if \((dirty\.current && )?stillTheirs\(\)\) writeLocal/, 'every copy on the device is checked');
});

test('every way a sign-in ends on the website clears them', () => {
  const session = src('lib/session.tsx');
  const between = (from, to) => session.slice(session.indexOf(from), session.indexOf(to, session.indexOf(from)));
  assert.match(between('const signOut = useCallback', '}, []);'), /clearLeftBehind\(\)/);
  assert.match(between('error.status === 401', 'return;'), /clearLeftBehind\(\)/, 'the server ended it');
  assert.match(between('if (!getToken()) {', 'return;'), /if \(lastMember\(\)\) clearLeftBehind\(\)/, 'not kept signed in');
  for (const name of ['signIn', 'register', 'applyAuth']) assert.match(between(`const ${name} = useCallback`, '}, []);'), /clearIfAnother\(result\.user\.id\)/, name);
  assert.match(src('components/host/HostBuilder.tsx'), /const LOCAL_KEY = LISTING_KEY;/);
});

test('an address searched from before the sign-in ended is not searched again; a visitor’s own search is', () => {
  const store = new Map();
  let state = { __NA: true };
  const left = load('lib/leftBehind.ts', { './exploreFilters': load('lib/exploreFilters.ts', {}) });
  const past = load('lib/pastSearch.ts', { react: {}, 'next/navigation': {}, './api': {}, './leftBehind': left });
  global.window = {
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    history: { get state() { return state; }, replaceState: (s) => { state = s; } },
    dispatchEvent: () => true,
  };
  try {
    past.markSearch(false);
    assert.deepEqual(state, { __NA: true }, 'a visitor’s search is not marked');
    assert.equal(past.fromEndedSignIn(false), false, 'so Back shows it again');
    past.markSearch(true);
    assert.equal(state.__NA, true, 'what the browser needs for Back stays');
    assert.equal(past.fromEndedSignIn(true), false, 'still signed in');
    left.clearLeftBehind();
    assert.equal(past.fromEndedSignIn(false), true, 'signed out');
    assert.equal(past.fromEndedSignIn(true), true, 'another member signed in since');
    assert.ok(![...store.values()].some((v) => /\D/.test(v)), 'only a number is kept');
  } finally { delete global.window; }
  for (const file of ['explore/ExploreApp', 'experiences/ExperiencesApp']) {
    const page = src(`components/${file}.tsx`);
    assert.ok(page.includes('const { q, ready } = useSearchWords();') && !page.includes("params.get('q')"), file);
  }
});
