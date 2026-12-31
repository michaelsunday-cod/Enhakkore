/* The logo's threads as loading and pull to refresh, everywhere in the app. */
import { MARK_THREADS, WEAVE_REST_MS, WEAVE_SPIN_MS, WEAVE_WIDTH, weaveLoop, weaveOpening, weavePath, weaveRest, weaveSpin, WEAVE_OPEN_MS } from '@enhakkore/shared';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react-native';
import { Platform, ScrollView, Text } from 'react-native';
import { Loader } from '../src/ui/Loader';
import * as motionModule from '../src/ui/motion';
import { PullRefresh } from '../src/ui/PullRefresh';

// The drawing itself happens natively, so the tests watch what it is asked to draw.
jest.mock('@enhakkore/shared', () => {
  const real = jest.requireActual('@enhakkore/shared');
  return { ...real, weaveLoop: jest.fn(real.weaveLoop) };
});
const drawn = weaveLoop as unknown as jest.Mock;
const pose = () => drawn.mock.lastCall?.[0] as number[];

const hidden = { includeHiddenElements: true };
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const drawing = () => JSON.stringify(screen.toJSON());
const phone = Platform.OS;

afterEach(() => {
  Platform.OS = phone;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));

// The recovery screen keeps the phone's: it may use nothing of the app's, which may be what broke.
test('no screen uses the phone\'s own spinner', () => {
  const root = join(__dirname, '..');
  const own = [...files(join(root, 'src')), ...files(join(root, 'app'))].filter((f) => !/PullRefresh|CrashScreen/.test(f) && /<(ActivityIndicator|RefreshControl)\b/.test(readFileSync(f, 'utf8')));
  expect(own).toEqual([]);
});

describe('the movement', () => {
  test('starts and ends every round as the whole logo, and never lets go of it', () => {
    expect(weaveSpin(0)).toEqual([0, 1, 0]);
    let turned = 0;
    for (let t = 0; t <= WEAVE_SPIN_MS; t += 10) {
      const [s, e, angle] = weaveSpin(t);
      expect(s).toBeLessThanOrEqual(0.3001);
      expect(e).toBeGreaterThanOrEqual(0.9199);
      expect(angle).toBeGreaterThanOrEqual(turned);
      turned = angle;
      expect(weaveLoop([s, e, angle])).not.toMatch(/NaN|Infinity/);
    }
    expect(turned).toBeCloseTo(Math.PI * 2, 5);
  });

  test.each([0, 200, 700, 1100, 1550])('stopping after %i ms carries on without a jump and rests as the logo', (t) => {
    const now = weaveSpin(t);
    weaveRest(t, 0).forEach((v, i) => expect(v).toBeCloseTo(now[i], 5));
    const [s, e, angle] = weaveRest(t, WEAVE_REST_MS);
    expect(s).toBeCloseTo(0, 5);
    expect(e).toBeCloseTo(1, 5);
    // Any third of a turn is the same logo.
    const thirds = angle / ((Math.PI * 2) / 3);
    expect(thirds).toBeCloseTo(Math.round(thirds), 5);
  });

  test('the opening ends as the logo', () => {
    expect(weaveOpening(WEAVE_OPEN_MS)).toBe(weavePath({ s: [0, 0, 0], e: [1, 1, 1], width: WEAVE_WIDTH, angle: -0, scale: 1, y: 43.5526 }));
  });
});

describe('Loader', () => {
  test('keeps moving, in the colour it is given, and says it is busy', async () => {
    jest.useFakeTimers();
    await render(<Loader size="large" color="#123456" accessibilityLabel="Loading…" />);
    const box = screen.getByLabelText('Loading…');
    expect(box.props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityState: { busy: true } });
    expect(drawing()).toContain(`"payload":${0xff123456}`);
    await pass(400);
    const first = pose();
    expect(first[0]).toBeGreaterThan(0);
    await pass(400);
    expect(pose()).not.toEqual(first);
    // Still going long after.
    await pass(WEAVE_SPIN_MS * 2);
    const later = pose();
    await pass(400);
    expect(pose()).not.toEqual(later);
  });

  test('with reduced motion the whole logo stands still', async () => {
    jest.useFakeTimers();
    jest.spyOn(motionModule, 'useReducedMotion').mockReturnValue(true);
    await render(<Loader accessibilityLabel="Loading…" />);
    expect(drawing()).toContain(MARK_THREADS[2]);
    await pass(400);
    expect(drawing()).toContain(MARK_THREADS[2]);
  });
});

describe('PullRefresh', () => {
  const page = (refreshing: boolean, onRefresh = jest.fn()) => (
    <ScrollView testID="page" refreshControl={<PullRefresh refreshing={refreshing} onRefresh={onRefresh} tintColor="#123456" progressBackgroundColor="#EEEEEE" progressViewOffset={10} />}>
      <Text>Page</Text>
    </ScrollView>
  );

  test('iPhone: the logo waits above the page and adds nothing to its length', async () => {
    jest.useFakeTimers();
    await render(page(false));
    expect(screen.getByText('Page')).toBeOnTheScreen();
    expect(drawing()).toContain(weaveLoop([0, 1, 0]).slice(0, 60));
    expect(drawing()).toMatch(/"height":0/);
    drawn.mockClear();
    await pass(400);
    expect(pose()?.[0] ?? 0).toBeCloseTo(0, 5);
    await screen.rerender(page(true));
    await pass(600);
    expect(pose()[0]).toBeGreaterThan(0.05);
    await screen.rerender(page(false));
    await pass(WEAVE_REST_MS + 200);
    expect(pose()[0]).toBeCloseTo(0, 5);
    expect(pose()[1]).toBeCloseTo(1, 5);
    const calls = drawn.mock.calls.length;
    await pass(500);
    expect(drawn.mock.calls.length).toBe(calls);
  });

  test('Android: the logo sits on the disc only while it reloads', async () => {
    Platform.OS = 'android';
    await render(<PullRefresh refreshing={false} tintColor="#123456" progressBackgroundColor="#EEEEEE"><Text>Page</Text></PullRefresh>);
    expect(screen.queryByTestId('pull-refresh-logo', hidden)).toBeNull();
    await screen.rerender(<PullRefresh refreshing progressViewOffset={10} tintColor="#123456" progressBackgroundColor="#EEEEEE"><Text>Page</Text></PullRefresh>);
    expect(screen.getByTestId('pull-refresh-logo', hidden)).toHaveStyle({ top: 34, height: 40 });
  });
});
