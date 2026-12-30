/*
 * The owner's rules for the end of an action: green only for what the server has confirmed,
 * grey while someone still has to answer, red for destructive buttons, and nothing moving
 * with Reduce Motion. Run with: npm test (apps/web).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const SRC = path.join(__dirname, '../src');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []));

/** Loads one component as the server would draw it. */
function load(p) {
  const js = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const m = new Module(p);
  m.require = (id) => (id === 'next/link' ? { __esModule: true, default: (props) => React.createElement('a', props) } : id === './index' ? { cx: (...v) => v.filter(Boolean).join(' ') } : require(id));
  m._compile(js, path.join(SRC, p));
  return m.exports;
}
const { Finish } = load('components/ui/Finish.tsx');
const draw = (props) => renderToStaticMarkup(React.createElement(Finish, props));

test('confirmed is a green circle with a tick', () => {
  const html = draw({ outcome: 'done', title: 'You are registered' });
  assert.match(html, /bg-\[#15753a\]/);
  assert.match(html, /enh-finish-tick/);
});

test('waiting is grey with a clock: never green, never a tick', () => {
  const html = draw({ outcome: 'waiting', title: 'Request received' });
  assert.doesNotMatch(html, /15753a|safari|enh-finish-tick/);
  assert.match(html, /bg-sand/);
  assert.match(html, /<circle/);
});

test('details that are missing are left out, not shown empty', () => {
  const html = draw({ outcome: 'done', title: 'Done', facts: [{ label: 'Reference', value: 'ENH-SAMPLE' }, { label: 'Where', value: '' }, { label: 'When', value: null }] });
  assert.match(html, /ENH-SAMPLE/);
  assert.doesNotMatch(html, /Where|When/);
});

test('with Reduce Motion nothing animates: every finish animation sits inside no-preference', () => {
  const css = read('app/globals.css');
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference) {\n    .enh-finish-mark'));
  const inside = block.slice(0, block.indexOf('\n  }'));
  for (const c of ['mark', 'tick', 'words', 'facts']) assert.ok(inside.includes(`.enh-finish-${c} {`), c);
  assert.equal(css.replace(inside, '').match(/animation: enh-finish/g), null);
});

test('a link to WhatsApp is an ordinary button, not a green one', () => {
  const green = /<a\b[^>]*(wa\.me|whatsapp|waHref|href=\{wa\}|reserveHref)[^>]*bg-(\[#(217a4d|25d366|15753a)\]|safari-[56]00)/i;
  const bad = files(SRC).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => (green.test(l) ? `${path.relative(SRC, f)}:${i + 1}` : null)).filter(Boolean));
  assert.deepEqual(bad, []);
});

test('buttons that approve or accept are not green before anything is approved', () => {
  const bad = files(SRC).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => (/<button[^\n]*bg-(\[#(217a4d|25d366)\]|safari-500)[^\n]*>(Accept|Approve|Add|Donate)</.test(l) ? `${path.relative(SRC, f)}:${i + 1}` : null)).filter(Boolean));
  assert.deepEqual(bad, []);
});

test('the requests somebody still has to answer end in waiting, not done', () => {
  for (const f of ['Actions', 'PartnerForm', 'EventPlanForm', 'TripRequest', 'Reservations']) {
    const s = read(`components/public/${f}.tsx`);
    assert.match(s, /outcome="waiting"/, f);
    assert.doesNotMatch(s, /outcome="done"|bg-safari-50/, f);
  }
  assert.match(read('app/private-trips/PrivateTripsClient.tsx'), /outcome="waiting"/);
});

test('the event finish opens only after the server answered, and a held ticket is not "done"', () => {
  const s = read('components/public/RegisterForm.tsx');
  assert.ok(s.indexOf('const answer = await api.post') < s.indexOf('setFinish(true)'));
  assert.equal(s.match(/setFinish\(true\)/g).length, 1);
  assert.match(s, /outcome=\{confirmed \? 'done' : 'waiting'\}/);
});

test('a destructive question has a red button', () => {
  assert.match(read('components/ui/AskSheet.tsx'), /danger \? 'bg-\[#b42318\] text-white'/);
});
