/** Problems found on iPhone simulators (iOS 18.6, 26.5). The real proof is the ios-safari-check workflow; these keep the fixes in place. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const WEB = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
const css = read('src/app/globals.css');

test('text boxes are 16px on touch screens, so Safari does not zoom in', () => {
  const block = /does not zoom back out\.[\s\S]*?@media \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  assert.match(block, /textarea, select/);
  assert.match(block, /font-size: 1rem/);
});

test('date and time boxes stay inside their column on iPhone', () => {
  const block = /@supports \(-webkit-touch-callout: none\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  for (const type of ['date', 'time', 'datetime-local', 'month']) assert.ok(block.includes(`input[type='${type}']`), type);
  assert.match(block, /min-width: 0/);
  assert.match(block, /max-width: 100%/);
});

test('a phone on its side keeps the page clear of the camera cut-out', () => {
  assert.match(css, /orientation: landscape[\s\S]*?body \{ padding-inline: env\(safe-area-inset-left\) env\(safe-area-inset-right\)/);
});

test('a trip chat opened while signed out asks to sign in and comes back', () => {
  assert.match(read('src/app/account/groups/[id]/page.tsx'), /status === 'anonymous'\) router\.replace\(`\/signin\?next=/);
});

test('nothing is white on white: the days-to-go label and the bell', () => {
  assert.doesNotMatch(read('src/app/account/groups/[id]/page.tsx'), /<Badge tone="dark" className="[^"]*bg-white/);
  assert.match(read('src/components/layout/AppBar.tsx'), /bg-\[#b42318\][^>]*>\{unread > 9 \? '9\+' : unread\}/);
});

test('the retired E mark is not shown on browser tabs or notifications', () => {
  assert.match(read('src/app/layout.tsx'), /icon: ownTabIcon\(/);
  assert.doesNotMatch(read('public/sw.js'), /favicon-32/);
});

const files = (dir) => fs.readdirSync(path.join(WEB, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx$/.test(e.name) ? [`${dir}/${e.name}`] : []));

test('member pages write a username without the @ sign', () => {
  const wrong = files('src').filter((f) => !f.includes('/admin/')).flatMap((f) => read(f).split('\n').flatMap((l, i) => (!l.trim().startsWith('//') && /@(username|\$?\{[^}]*username\})/.test(l) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(wrong, []);
});

test('icons are drawn as lines in the text colour; what members write keeps its own', () => {
  const face = /font-family: "Enhakkore Line Symbols";[\s\S]*?unicode-range: ([^;]+);/.exec(read('src/app/fonts.css'))?.[1] ?? '';
  const covers = (c) => face.split(',').some((r) => { const [a, b = a] = r.trim().replace('U+', '').split('-').map((x) => parseInt(x, 16)); return c >= a && c <= b; });
  for (const c of '📅📍👥💬🔔🏆🎮💳') assert.ok(covers(c.codePointAt(0)), c);
  for (const c of '0A🟥🟨') assert.ok(!covers(c.codePointAt(0)), `${c} keeps its own look`);
  assert.match(css, /--font-sans: 'Enhakkore Line Symbols'/);
  assert.match(css, /\.own-symbols, input, textarea \{\s*font-family: var\(--font-schibsted\)/);
  assert.match(read('src/components/chat/ChatFrame.tsx'), /own-symbols relative max-w/);
});

test('a phone page names itself once, in the bar', () => {
  assert.match(read('src/components/layout/DashboardShell.tsx'), /namedInBar && 'max-md:hidden'/);
  assert.doesNotMatch(read('src/app/account/study-groups/page.tsx'), /<h2[^>]*>My Study Groups/);
});

test('sideways, the photo heading fits above the bottom bar and Nia’s chat stays out of the cut-out', () => {
  assert.match(css, /max-height: 500px\) \{\s*\.hero-top \{ height: calc\(100svh/);
  assert.match(css, /\.nia-panel \{[^}]*right: max\([^)]*safe-area-inset-right/);
});

test('opening a page never scrolls it down to centre a chip in a row', () => {
  for (const f of ['src/components/xp/LiveScores.tsx', 'src/components/ui/canvas.tsx']) assert.doesNotMatch(read(f), /scrollIntoView/, f);
});

test('sideways, photos and dark pages run to both edges of the screen', () => {
  assert.match(css, /\.page-shell \{ width: auto;/);
  assert.match(read('src/components/layout/PublicShell.tsx'), /className="page-shell /);
  assert.match(read('src/components/auth/NightAuthShell.tsx'), /className="bleed-x /);
});

test('a username the server writes with an @ is shown without it, and what people write is left alone', () => {
  const api = read('src/lib/api.ts');
  assert.match(api, /return plainNames\(payload\) as T/);
  const names = read('src/lib/names.ts');
  assert.match(names, /'author'/);
  assert.doesNotMatch(names, /'body'|'message'|'caption'|'title'/);
});

test('in dark mode the dark logo picture sits on a plate that stays white', () => {
  const css = read('src/app/globals.css');
  assert.equal((css.match(/background: #fffffe; border-radius: var\(--plate-radius/g) || []).length, 2);
  assert.match(read('postcss/theme-roles.cjs'), /'#fffffe': 'keep'/);
});

test('a saved heart is pink, as in the app', () => {
  assert.match(read('src/app/globals.css'), /--like: #d81b60; --like-on-image: #ff4f81;/);
  for (const f of ['public/Actions', 'explore/BnbClient', 'explore/ExploreApp', 'discover/Discover']) assert.match(read(`src/components/${f}.tsx`), /var\(--like/, f);
});
