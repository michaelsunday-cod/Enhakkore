/* The logo's threads as loading and pull to refresh, everywhere in the app. */
import { MARK_THREADS, WEAVE_REST_MS, WEAVE_SPIN_MS, WEAVE_WIDTH, weaveLoop, weaveOpening, weavePath, weaveRest, weaveSpin, WEAVE_OPEN_MS } from '@enhakkore/shared';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react-native';
import { Platform, ScrollView, Text } from 'react-native';
import { Loader } from '../src/ui/Loader';
import * as motionModule from '../src/ui/motion';
import { PULL_REST, PullRefresh, pageStretch } from '../src/ui/PullRefresh';
import type { ReactElement } from 'react';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { getAnimatedStyle } from 'react-native-reanimated';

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

  // Its types say it takes nothing and gives nothing back; it does both.
  const styleOf = getAnimatedStyle as unknown as (view: unknown) => { transform: { translateY: number }[] };
  const pull = async (far: number) => {
    await act(async () => fireGestureHandler(getByGestureTestId('pull') as never, [{ state: State.BEGAN, translationY: 0 }, { state: State.ACTIVE, translationY: 0 }, { translationY: far / 2 }, { translationY: far }, { state: State.END, translationY: far, velocityY: 0 }] as never));
  };
  const android = (ui: ReactElement) => render(<GestureHandlerRootView>{ui}</GestureHandlerRootView>);

  test('Android: no disc over a still page; the logo waits above it, and the page itself opens the gap while it reloads', async () => {
    Platform.OS = 'android';
    jest.useFakeTimers();
    const onRefresh = jest.fn();
    const view = await android(page(false, onRefresh));
    const at = () => styleOf(screen.getByTestId('pull-refresh-page', hidden)).transform[0].translateY;
    const now = (refreshing: boolean) => view.rerender(<GestureHandlerRootView>{page(refreshing, onRefresh)}</GestureHandlerRootView>);
    expect(screen.getByTestId('pull-refresh-logo', hidden)).toBeTruthy();
    // A reload in the background does not move the page.
    await now(true);
    await pass(900);
    expect(at()).toBe(0);
    await now(false);
    await pull(420);
    await now(true);
    await pass(1500);
    expect(at()).toBeCloseTo(PULL_REST, 0);
    await now(false);
    for (let i = 0; i < 3; i++) await pass(1000);
    expect(at()).toBeCloseTo(0, 0);
  });

  test('Android: a page with nothing to reload stretches, with no logo; iPhones need nothing for it', async () => {
    expect(pageStretch()).toBeUndefined();
    Platform.OS = 'android';
    await android(<ScrollView refreshControl={pageStretch()}><Text>Page</Text></ScrollView>);
    expect(screen.getByTestId('pull-refresh-page', hidden)).toBeTruthy();
    expect(screen.queryByTestId('pull-refresh-logo', hidden)).toBeNull();
  });

  test('Android: pulled far and let go, it reloads once; a small pull only springs back', async () => {
    Platform.OS = 'android';
    jest.useFakeTimers();
    const onRefresh = jest.fn();
    await android(page(false, onRefresh));
    await pull(40);
    await pass(1500);
    expect(onRefresh).not.toHaveBeenCalled();
    await pull(420);
    await pass(1500);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
