/* Every screen is listed in app/_layout: one left out stays open after sign-out (P1-60). */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(__dirname, '..', 'app');
const files = (dir: string, at = ''): string[] =>
  readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));

/** Readable without an account, or only passes a link on. */
const OPEN = ['legal/index', 'legal/[doc]', 'invite/[kind]/[slug]', 'voting/[slug]', 'onboarding', 'open'];

test('every private screen is in the signed-in group', () => {
  const layout = readFileSync(join(app, '_layout.tsx'), 'utf8');
  const start = layout.indexOf('<Stack.Protected guard={access.members}');
  const members = layout.slice(start, layout.indexOf('</Stack.Protected>', start));
  const listed = new Set([...members.matchAll(/Stack\.Screen name="([^"]+)"/g)].map((m) => m[1]!));
  const screens = files(app)
    .filter((f) => f.endsWith('.tsx') && !f.startsWith('(') && !f.startsWith('+') && !f.endsWith('_layout.tsx'))
    .map((f) => f.slice(0, -4));
  expect(screens.length).toBeGreaterThan(50);
  expect(screens.filter((s) => !OPEN.includes(s) && !listed.has(s))).toEqual([]);
});
