/**
 * Regression test for the rare "page rebuilt" error (Section 4 hydration investigation).
 *
 * Cause: the React that Next.js 15.5.x bundles (19.2.0-canary-0bdb9206-20250818) mishandles *replaying*
 * a unit of work that suspended during hydration. The replay claims the next DOM node as if it were the
 * suspended element, hydration fails, and React throws the server HTML away and rebuilds the page.
 * Fixed by React #35494 ("Correctly handle replaying when hydrating"), first bundled in Next.js 16.2.
 *
 * The scenario in hydration-replay/ (entry.js + page.html) is the original reproduction, kept unchanged:
 * a wrapper <div> whose child is a promise React has not seen yet, hydrated inside startTransition as
 * Next.js does. It is bundled with esbuild against the React *inside* the Next.js package — the copy the
 * App Router actually runs — and loaded in headless Chrome.
 *
 * - The installed Next.js must hydrate it with no error, keep the server's DOM nodes and log nothing.
 * - With HYDRATION_REPLAY_OLD_NEXT set to an unpacked Next.js 15.5.29 package (CI downloads one), the
 *   same scenario must still fail there. That proves the test detects the bug rather than passing on
 *   everything.
 *
 * No new dependency: esbuild is already installed at the repo root, and Chrome is driven directly over
 * its DevTools pipe. Set CHROME_PATH if Chrome is not found.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const WEB = path.resolve(__dirname, '..');
const ROOT = path.resolve(WEB, '..', '..');
const FIXTURE = path.join(__dirname, 'hydration-replay');

const FIXED_REACT = '19.3.0-canary-89d7b2b4-20261123';
const BROKEN_REACT = '19.2.0-canary-0bdb9206-20250818';
// A line the fix adds to replayBeginWork in react-dom-client (development and production builds).
const FIX_MARKER = 'fiber === hydrationParentFiber';

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of names) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(mac)) return mac;
  throw new Error('Chrome not found: install Chrome or set CHROME_PATH to run the hydration regression test');
}

function reactDomClient(nextDir, mode) {
  return fs.readFileSync(path.join(nextDir, 'dist/compiled/react-dom/cjs', `react-dom-client.${mode}.js`), 'utf8');
}

/** Minimal Chrome DevTools Protocol client over --remote-debugging-pipe (no WebSocket, no port). */
async function withChrome(fn) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hydration-chrome-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let stderr = '';
  chrome.stderr.on('data', (d) => { stderr += d; });
  const [toChrome, fromChrome] = [chrome.stdio[3], chrome.stdio[4]];
  let nextId = 1; let buffer = '';
  const pending = new Map(); const listeners = [];
  fromChrome.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const msg = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
        msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result);
      } else if (msg.method) listeners.forEach((l) => l(msg));
    }
  });
  const exited = new Promise((_, reject) => chrome.on('exit', (code) => reject(new Error(`Chrome exited (${code}): ${stderr.slice(-400)}`))));
  const send = (method, params = {}, sessionId) => {
    const id = nextId++;
    const reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    return Promise.race([reply, exited]);
  };
  try {
    return await fn({ send, on: (l) => listeners.push(l) });
  } finally {
    exited.catch(() => {});
    chrome.kill('SIGKILL');
    await new Promise((r) => (chrome.exitCode !== null ? r() : chrome.once('exit', r)));
    // Chrome's helper processes can still be writing to the profile for a moment after it exits.
    // Removing the temporary profile is housekeeping: retry, and never fail the test over it.
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left in tmp */ }
  }
}

/** Bundles the scenario against one Next.js package's React and hydrates it in Chrome. */
async function runScenario(nextDir, mode) {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), `hydration-replay-${mode}-`));
  try {
    const compiled = path.join(nextDir, 'dist/compiled');
    await esbuild.build({
      entryPoints: [path.join(FIXTURE, 'entry.js')], bundle: true, outfile: path.join(out, 'bundle.js'),
      define: { 'process.env.NODE_ENV': JSON.stringify(mode) }, minify: mode === 'production', logLevel: 'error',
      alias: { 'next/dist/compiled': compiled, react: path.join(compiled, 'react'), 'react-dom/client': path.join(compiled, 'react-dom/client') },
    });
    fs.copyFileSync(path.join(FIXTURE, 'page.html'), path.join(out, 'page.html'));
    return await withChrome(async ({ send, on }) => {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const consoleMsgs = [];
      on((msg) => {
        if (msg.sessionId !== sessionId) return;
        if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
          const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
          consoleMsgs.push(`${msg.params.type}: ${text.slice(0, 160)}`);
        }
        if (msg.method === 'Runtime.exceptionThrown') {
          const d = msg.params.exceptionDetails;
          consoleMsgs.push(`pageerror: ${(d.exception?.description || d.text).slice(0, 160)}`);
        }
      });
      await send('Runtime.enable', {}, sessionId);
      await send('Page.enable', {}, sessionId);
      await send('Page.navigate', { url: 'file://' + path.join(out, 'page.html') }, sessionId);
      const deadline = Date.now() + 10000;
      for (;;) {
        const { result } = await send('Runtime.evaluate', { expression: 'window.__result && JSON.stringify(window.__result)', returnByValue: true }, sessionId);
        if (result.value) return { ...JSON.parse(result.value), consoleMsgs };
        if (Date.now() > deadline) throw new Error(`no result from the page after 10 s; console: ${consoleMsgs.join(' | ')}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    });
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

const installedNext = path.dirname(require.resolve('next/package.json', { paths: [WEB] }));

for (const mode of ['development', 'production']) {
  test(`installed Next.js (${mode}): the bundled React has the replay fix and hydrates without a rebuild`, { timeout: 60000 }, async () => {
    assert.ok(reactDomClient(installedNext, mode).includes(FIX_MARKER), `react-dom-client.${mode}.js must contain the fix`);
    const r = await runScenario(installedNext, mode);
    assert.equal(r.reactVersion, FIXED_REACT, 'the website must run the React bundled with the installed Next.js');
    assert.deepEqual(r.errors, [], 'no hydration error');
    assert.equal(r.wrapperKept, true, 'the server-rendered wrapper is kept (no client rebuild)');
    assert.equal(r.detailsKept, true, 'the server-rendered <details> is kept');
    assert.deepEqual(r.consoleMsgs, [], 'no console errors or warnings');
  });
}

const OLD = process.env.HYDRATION_REPLAY_OLD_NEXT;
const EXPECTED_OLD_ERROR = { development: /Hydration failed/, production: /Minified React error #418/ };
for (const mode of ['development', 'production']) {
  test(`Next.js 15.5.29 (${mode}): the same scenario still reproduces the old failure`, { timeout: 60000, skip: OLD ? false : 'set HYDRATION_REPLAY_OLD_NEXT to an unpacked next@15.5.29 package (CI does)' }, async () => {
    assert.ok(fs.existsSync(path.join(OLD, 'dist/compiled/react-dom')), `HYDRATION_REPLAY_OLD_NEXT has no dist/compiled/react-dom: ${OLD}`);
    assert.equal(JSON.parse(fs.readFileSync(path.join(OLD, 'package.json'), 'utf8')).version, '15.5.29');
    assert.ok(!reactDomClient(OLD, mode).includes(FIX_MARKER), 'the old React must not contain the fix');
    const r = await runScenario(OLD, mode);
    assert.equal(r.reactVersion, BROKEN_REACT);
    assert.ok(r.errors.length >= 1, 'hydration must fail on the old React');
    assert.match(r.errors[0].message, EXPECTED_OLD_ERROR[mode]);
    assert.equal(r.wrapperKept, false, 'the old React throws the server HTML away and rebuilds');
  });
}
