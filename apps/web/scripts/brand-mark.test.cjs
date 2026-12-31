const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = (p) => readFileSync(join(__dirname, '../../..', p), 'utf8');

test('the brand black and white are the same in the shared file, the website and the app', () => {
  const shared = read('packages/shared/src/brand.ts');
  const ground = /BRAND_GROUND = '(#[0-9A-F]{6})'/.exec(shared)[1];
  const on = /BRAND_ON_GROUND = '(#[0-9A-F]{6})'/.exec(shared)[1];
  assert.ok(read('apps/web/src/app/globals.css').includes(`--brand-ground: ${ground}; --brand-on-ground: ${on};`));
  assert.ok(read('apps/web/src/app/manifest.ts').includes(`background_color: '${ground}'`));
  assert.ok(read('apps/native/app.config.ts').includes(`const NIGHT = '${ground}'`));
});

test('Google and Apple stay off the sign-in pages until they work', () => {
  assert.match(read('apps/web/src/components/auth/ProviderButtons.tsx'), /SIGN_IN_PROVIDERS: SignInProvider\[\] = \[\];/);
  assert.match(read('apps/web/src/components/auth/ProviderButtons.tsx'), /if \(!providers\.length\) return null;/);
});

test('the mark is the three woven threads everywhere, and the tree and the round spinner are gone', () => {
  const shared = read('packages/shared/src/brand.ts');
  assert.match(shared, /MARK_THREADS = \[\n( {2}'M[^']+',\n){3}\]/);
  assert.match(read('apps/web/src/components/brand/BrandMark.tsx'), /MARK_THREADS\.map/);
  for (const file of ['brand/BrandMark.tsx', 'site/BrandIntro.tsx', 'auth/NightAuthShell.tsx', 'auth/EmailConfirmSheet.tsx', 'auth/ReauthSheet.tsx']) {
    assert.doesNotMatch(read(`apps/web/src/components/${file}`), /MARK_CANOPY|MARK_PEOPLE|animate-spin/, file);
  }
  for (const file of ['auth/EmailConfirmSheet.tsx', 'auth/ReauthSheet.tsx']) assert.match(read(`apps/web/src/components/${file}`), /<WeaveLoader/, file);
});

test('the weaving mark and the ring stand still with Reduce Motion', () => {
  const css = read('apps/web/src/app/globals.css');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .weave-in > g, .weave-in path { animation: none; }'));
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.welcome-cluster, \.welcome-upright, \.welcome-seat, \.welcome-words, \.welcome-words\.is-shown \{ transition: none; \}/);
});
