/** Votes made by members: what a visitor's device keeps, and two faults found while building the pages. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.resolve(__dirname, '..', 'src');
const store = new Map();
// Like a browser's storage: the saved names are the object's own keys.
globalThis.window = { localStorage: new Proxy({}, {
  get: (_, k) => ({ getItem: (n) => store.get(n) ?? null, setItem: (n, v) => void store.set(n, String(v)), removeItem: (n) => void store.delete(n) })[k],
  ownKeys: () => [...store.keys()],
  getOwnPropertyDescriptor: (_, k) => (store.has(k) ? { enumerable: true, configurable: true, value: store.get(k) } : undefined),
}) };

test('a visitor’s choices are kept for 24 hours, per vote, and signing out forgets them all', async () => {
  const { keepChoices, keptChoices, forgetChoices } = await import('../src/lib/voteChoices.ts');
  keepChoices('club', { Chair: 'a' });
  keepChoices('awards', { Singer: 'b' });
  store.set('enhakkore.other', 'stays');
  assert.deepEqual(keptChoices('club'), { Chair: 'a' });
  store.set('enh:v:club', JSON.stringify({ t: Date.now() - 25 * 3600e3, v: { Chair: 'a' } }));
  assert.equal(keptChoices('club'), null, 'too old');
  assert.equal(store.has('enh:v:club'), false, 'and removed from the device');
  forgetChoices();
  assert.equal(keptChoices('awards'), null);
  assert.equal(store.get('enhakkore.other'), 'stays');
  assert.match(fs.readFileSync(path.join(SRC, 'lib/session.tsx'), 'utf8'), /const clear = \(\) => \{\s*forgetChoices\(\);/);
});

test('every kind of vote has its own drawing, with its own colour name, so two on a page never mix', async () => {
  const { VOTE_ART } = await import('../../../packages/shared/src/voteArt.ts');
  const ids = Object.values(VOTE_ART).map((svg) => svg.match(/linearGradient id="([^"]+)"/)[1]);
  assert.equal(new Set(ids).size, 3);
  for (const svg of Object.values(VOTE_ART)) assert.doesNotMatch(svg, /<script|href|on\w+=/);
});

test('the page shell runs on the server only: no part that runs in the browser brings it in', () => {
  const wrong = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((f) => {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) return walk(p);
    if (!p.endsWith('.tsx')) return;
    const text = fs.readFileSync(p, 'utf8');
    if (/^\s*['"]use client['"]/.test(text) && /import \{[^}]*\bPublicShell\b/.test(text)) wrong.push(path.relative(SRC, p));
  });
  walk(SRC);
  assert.deepEqual(wrong, []);
});

test('Nia is an icon in every top bar and nothing of her floats over a page', () => {
  const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
  assert.ok(!fs.existsSync(path.join(SRC, 'components/nia/NiaLauncher.tsx')), 'the floating button is gone');
  assert.match(read('app/layout.tsx'), /<NiaHost enabled=\{nia\?\.enabled !== false\}>/);
  const bars = { 'components/site/Header.tsx': 2, 'components/layout/AppBar.tsx': 1, 'components/layout/DashboardShell.tsx': 2, 'components/chats/ChatsInbox.tsx': 2, 'components/chats/CommunityChatHome.tsx': 3, 'components/host/HostBuilder.tsx': 3, 'app/account/groups/[id]/page.tsx': 1, 'components/voting/YourVotes.tsx': 1, 'components/voting/VoteMaker.tsx': 1, 'app/not-found.tsx': 1 };
  for (const [file, n] of Object.entries(bars)) assert.equal(read(file).match(/<NiaButton /g)?.length, n, file);
  // Only the open chat is fixed to the screen; the icon takes its place from the bar it sits in.
  assert.equal(read('components/nia/NiaHost.tsx').match(/\bfixed\b/g)?.length, 1);
});

test('a rounded field shows its focus along its own corners, not as a square around it', () => {
  const css = fs.readFileSync(path.join(SRC, 'app/globals.css'), 'utf8');
  const box = css.match(/:is\(label, div, form\):has\(([^{]*)\{/)[1];
  assert.equal(box.match(/:not\(\[class\*=rounded\]\)/g)?.length, 2, 'the box around a rounded field is not outlined');
  assert.match(css, /:is\(label, div, form\) > :is\(input, textarea\)\.outline-none\[class\*=rounded\]:focus-visible \{\s*outline: 2px solid var\(--color-acacia-600\) !important;/);
});
