import fs from 'node:fs';
import path from 'node:path';

/**
 * A page whose picture reaches under the phone's clock must draw the shared shade, or a dark clock
 * disappears on a dark picture in the light theme (seen on the voting page on Android).
 */
const src = path.join(__dirname, '..', 'src', 'features');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []));
const screens = files(src).filter((f) => {
  const code = fs.readFileSync(f, 'utf8');
  return f.endsWith('Screen.tsx') && (/<(HeroButton|DetailHero)\b/.test(code) || /\bHero\b.*from '\.\/parts'/.test(code));
});

test('the pages that open with a picture are found', () => {
  expect(screens.map((f) => path.basename(f))).toEqual(expect.arrayContaining(['MemberVoteScreen.tsx', 'PlaceScreen.tsx', 'TripScreen.tsx', 'ProjectScreen.tsx', 'MemberScreen.tsx', 'ActivityScreen.tsx', 'EventScreen.tsx']));
});
test.each(screens.map((f) => [path.basename(f), f]))('%s keeps the clock readable over its picture', (_name, f) => {
  expect(fs.readFileSync(f, 'utf8')).toContain('<StatusShade />');
});
