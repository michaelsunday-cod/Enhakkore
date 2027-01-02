/* Votes and passes show Tanzania time, and the vote form reads typed times as Tanzania time, whatever the device is set to. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const src = (file) => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const ZONES = ['UTC', 'Africa/Dar_es_Salaam', 'America/New_York', 'Pacific/Auckland', 'America/Los_Angeles'];

/** What the pages' own code says on a device in each place. */
const SAY = `
const fs = require('fs'), ts = require('typescript');
function load(file, requires) {
  const mod = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (name) => requires[name]);
  return mod.exports;
}
const t = load('src/lib/placeTime.ts', { '@enhakkore/shared': load('../../packages/shared/src/time.ts', {}) });
const AT = '2026-12-19T21:30:00.000Z'; // 20 December 00:30 in Tanzania
console.log(JSON.stringify({
  vote: t.voteTime(AT), short: t.voteShort(AT), long: t.voteLong(AT), pass: t.passTime(AT),
  form: t.splitPlace(AT), typed: t.placeInstant('2026-12-20', '20:00').toISOString(),
  again: t.splitPlace(t.placeInstant('2027-03-28', '02:30').toISOString()), week: t.weekOn(new Date(AT)), today: t.placeDay(new Date(AT)),
}));`;

test('the same words and the same moment on a device anywhere', () => {
  const heard = ZONES.map((TZ) => execFileSync(process.execPath, ['-e', SAY], { cwd: path.join(__dirname, '..'), env: { ...process.env, TZ }, encoding: 'utf8' }));
  for (const [i, one] of heard.entries()) assert.equal(one, heard[0], ZONES[i]);
  const said = JSON.parse(heard[0]);
  for (const words of [said.vote, said.short, said.long, said.pass]) assert.match(words, /20 Dec.*00:30/);
  assert.deepEqual(said.form, { d: '2026-12-20', t: '00:30' });
  assert.equal(said.typed, '2026-12-20T17:00:00.000Z', '20:00 in Tanzania');
  assert.deepEqual(said.again, { d: '2027-03-28', t: '02:30' }, 'a time that does not exist where the clocks change');
  assert.deepEqual(said.week, { d: '2026-12-27', t: '20:00' });
  assert.equal(said.today, '2026-12-20');
});

test('the vote pages and passes use it, and write no time on the device’s own clock', () => {
  const files = [...fs.readdirSync(path.join(__dirname, '../src/components/voting')).filter((f) => f.endsWith('.tsx')).map((f) => `components/voting/${f}`), 'components/public/PassCard.tsx', 'app/account/passes/page.tsx'];
  for (const file of files) {
    const page = src(file);
    assert.doesNotMatch(page, /new Date\([^)]*\)\.toLocale|getHours\(|\bymd\(|new Date\(`/, file);
  }
  const maker = src('components/voting/VoteMaker.tsx');
  assert.match(maker, /today=\{placeDay\(new Date\(\)\)\}/);
  assert.match(maker, /min=\{placeDay\(new Date\(\)\)\}/);
});

test('the host form’s days start today in Tanzania', () => {
  const form = src('components/host/HostBuilder.tsx');
  const strips = form.match(/<DayStrip [^>]*/g);
  assert.ok(strips.length >= 2);
  for (const strip of strips) assert.match(strip, /today=\{placeDay\(new Date\(\)\)\}|from=\{f\.startDate\}/);
});
