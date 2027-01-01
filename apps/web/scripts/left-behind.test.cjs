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

test('every way a sign-in ends on the website clears them', () => {
  const session = src('lib/session.tsx');
  const between = (from, to) => session.slice(session.indexOf(from), session.indexOf(to, session.indexOf(from)));
  assert.match(between('const signOut = useCallback', '}, []);'), /clearLeftBehind\(\)/);
  assert.match(between('error.status === 401', 'return;'), /clearLeftBehind\(\)/, 'the server ended it');
  assert.match(between('if (!getToken()) {', 'return;'), /if \(lastMember\(\)\) clearLeftBehind\(\)/, 'not kept signed in');
  for (const name of ['signIn', 'register', 'applyAuth']) assert.match(between(`const ${name} = useCallback`, '}, []);'), /clearIfAnother\(result\.user\.id\)/, name);
  assert.match(src('components/host/HostBuilder.tsx'), /const LOCAL_KEY = LISTING_KEY;/);
});
