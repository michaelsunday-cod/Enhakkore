/**
 * The Weave in motion: the logo's three threads as living lines. The app and the website both draw
 * the opening, loading and reload from here, so they move in exactly the same way.
 *
 * A thread runs along its own path from 0 to 1. Its ends tuck under the next thread and stop a small
 * gap short of it, which is what makes the logo. Everything is one filled outline with nothing
 * painted over, so it sits on any colour or picture. The functions are worklets: in the app they
 * run on the UI thread.
 */

/** The middle of one thread, evenly spaced from end to end, on the logo's 100 grid. */
const X = [
  32.05, 34.33, 36.66, 39.02, 41.4, 43.81, 46.24, 48.67, 51.11, 53.54, 55.97, 58.38, 60.77, 63.13, 65.46, 67.74,
  69.97, 72.15, 74.25, 76.27, 78.19, 80, 81.67, 83.2, 84.56, 85.71, 86.63, 87.27, 87.59, 87.56, 87.14, 86.33,
  85.14, 83.59, 81.74, 79.66, 77.41, 75.07, 72.66, 70.22, 67.79, 65.38, 63.01, 60.69, 58.42, 56.23, 54.1, 52.04,
  50.07,
];
const Y = [
  53.84, 54.7, 55.43, 56.04, 56.53, 56.9, 57.15, 57.28, 57.29, 57.17, 56.94, 56.58, 56.09, 55.49, 54.76, 53.91,
  52.93, 51.83, 50.6, 49.23, 47.73, 46.09, 44.33, 42.43, 40.4, 38.26, 36, 33.65, 31.24, 28.8, 26.4, 24.11, 21.99,
  20.11, 18.53, 17.26, 16.31, 15.65, 15.29, 15.18, 15.32, 15.69, 16.25, 16.99, 17.89, 18.94, 20.12, 21.44, 22.87,
];
const LAST = X.length - 1;
/** How long a thread is, and the point the three of them turn about. */
const LENGTH = 117;
const CX = 50;
const CY = 43.5526;
const TURN = (Math.PI * 2) / 3;
/** How thick the logo's threads are, and the gap where one goes under another. */
export const WEAVE_WIDTH = 12.74;
const GAP = 4;
/** Turns a control point into a quarter of an ellipse. */
const ROUND = 0.5523;

// A worklet can only use another that stands above it, so the small ones come first.
function pt(x: number, y: number): string {
  'worklet';
  return Math.round(x * 100) / 100 + ' ' + Math.round(y * 100) / 100;
}

/** A smooth line through the points, forwards or backwards, starting from the first of them. */
function edge(x: number[], y: number[], back: boolean): string {
  'worklet';
  const n = x.length - 1;
  let d = '';
  for (let i = 1; i < n; i++) {
    const a = back ? n - i : i;
    const b = back ? a - 1 : a + 1;
    d += 'Q' + pt(x[a], y[a]) + ' ' + (i === n - 1 ? pt(x[b], y[b]) : pt((x[a] + x[b]) / 2, (y[a] + y[b]) / 2));
  }
  return d;
}

/** The end of a thread from one edge to the other, standing out by (tx, ty); flat when that is nothing. */
function cap(x1: number, y1: number, x2: number, y2: number, tx: number, ty: number): string {
  'worklet';
  if (tx * tx + ty * ty < 0.0001) return 'L' + pt(x2, y2);
  const mx = (x1 + x2) / 2 + tx;
  const my = (y1 + y2) / 2 + ty;
  const hx = ((x2 - x1) / 2) * ROUND;
  const hy = ((y2 - y1) / 2) * ROUND;
  const kx = tx * ROUND;
  const ky = ty * ROUND;
  return (
    'C' + pt(x1 + kx, y1 + ky) + ' ' + pt(mx - hx, my - hy) + ' ' + pt(mx, my) +
    'C' + pt(mx + hx, my + hy) + ' ' + pt(x2 + kx, y2 + ky) + ' ' + pt(x2, y2)
  );
}

/** Slow at both ends. */
function soft(x: number): number {
  'worklet';
  return (1 - Math.cos(Math.PI * x)) / 2;
}
function part(t: number, a: number, b: number): number {
  'worklet';
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

/** Where the threads are at one moment: each from `s` to `e`, how thick, and how far turned (radians). */
export interface WeavePose {
  s: readonly number[];
  e: readonly number[];
  width: number;
  angle: number;
  scale: number;
  /** Where the middle of the turn sits on the 100 grid. */
  y: number;
}

/** The outline of the three threads as one SVG path, for a drawing with MARK_VIEWBOX. */
export function weavePath(pose: WeavePose): string {
  'worklet';
  const half = pose.width / 2;
  const cut = (half + GAP) / 113;
  let d = '';
  for (let k = 0; k < 3; k++) {
    // An end that has come out from under its neighbour is round; one still tucked under is cut straight.
    const from = Math.max(pose.s[k], cut);
    const to = Math.min(pose.e[k], 1 - cut);
    if (to - from < 0.002) continue;
    const capA = Math.min(half, Math.max(0, (pose.s[k] - cut) * LENGTH));
    const capB = Math.min(half, Math.max(0, (1 - cut - pose.e[k]) * LENGTH));
    const turn = pose.angle + k * TURN;
    const cos = Math.cos(turn) * pose.scale;
    const sin = Math.sin(turn) * pose.scale;
    const n = Math.max(3, Math.ceil((to - from) * 34));
    // Both edges of the thread, from its middle outwards.
    const lx: number[] = [];
    const ly: number[] = [];
    const rx: number[] = [];
    const ry: number[] = [];
    // The way the thread is heading at its two ends, for the caps.
    let ax = 0;
    let ay = 0;
    let bx = 0;
    let by = 0;
    // The far end meets its neighbour at a slant: its inner edge stops sooner, so the gap stays even.
    const slant = (1 - capB / half) * (pose.width / WEAVE_WIDTH);
    for (let side = 1; side >= -1; side -= 2) {
      const stop = to + ((side > 0 ? -3.1 : 2.2) / LENGTH) * slant;
      for (let i = 0; i <= n; i++) {
        const at = (from + ((stop - from) * i) / n) * LAST;
        const j = Math.min(LAST - 1, Math.floor(at));
        const f = at - j;
        const px = X[j] + (X[j + 1] - X[j]) * f - CX;
        const py = Y[j] + (Y[j + 1] - Y[j]) * f - CY;
        // The heading is blended between neighbouring points, so the edges stay smooth.
        const h = Math.max(0, j - 1);
        const m = Math.min(LAST, j + 2);
        const tx = (X[j + 1] - X[h]) * (1 - f) + (X[m] - X[j]) * f;
        const ty = (Y[j + 1] - Y[h]) * (1 - f) + (Y[m] - Y[j]) * f;
        const size = Math.sqrt(tx * tx + ty * ty) || 1;
        const ux = (tx * cos - ty * sin) / size;
        const uy = (tx * sin + ty * cos) / size;
        const qx = CX + px * cos - py * sin + uy * half * side;
        const qy = pose.y + px * sin + py * cos - ux * half * side;
        (side > 0 ? lx : rx).push(qx);
        (side > 0 ? ly : ry).push(qy);
        if (i === 0) {
          ax = ux;
          ay = uy;
        }
        bx = ux;
        by = uy;
      }
    }
    d += 'M' + pt(lx[0], ly[0]) + edge(lx, ly, false) + cap(lx[n], ly[n], rx[n], ry[n], bx * capB, by * capB);
    d += edge(rx, ry, true) + cap(rx[0], ry[0], lx[0], ly[0], -ax * capA, -ay * capA) + 'Z';
  }
  return d;
}

/** One round of loading, in milliseconds: the threads loosen, circle once and weave back. */
export const WEAVE_SPIN_MS = 1600;
/** How long loading takes to come to rest as the whole logo once it is over. */
export const WEAVE_REST_MS = 560;

/** [start, end, angle] of every thread, `t` milliseconds into loading. The back end lets go first and arrives last. */
export function weaveSpin(t: number): [number, number, number] {
  'worklet';
  const round = Math.floor(t / WEAVE_SPIN_MS);
  const p = t / WEAVE_SPIN_MS - round;
  const lag = 0.055 * Math.sin(2 * Math.PI * p);
  return [
    0.3 * Math.abs(Math.sin(Math.PI * (p - lag))) ** 2.4,
    1 - 0.08 * Math.abs(Math.sin(Math.PI * (p + lag))) ** 2.4,
    TURN * 3 * (round + p - 0.1 * Math.sin(2 * Math.PI * p)),
  ];
}

/** Coming to rest: carries on at the speed loading had when it stopped at `t`, `since` milliseconds ago, and settles as the logo. */
export function weaveRest(t: number, since: number): [number, number, number] {
  'worklet';
  const now = weaveSpin(t);
  const before = weaveSpin(Math.max(0, t - 8));
  const dt = Math.max(0.001, t - Math.max(0, t - 8));
  const p = Math.min(1, since / WEAVE_REST_MS);
  const q = p * p;
  const r = q * p;
  const ends = [0, 1, 0];
  const speed = (now[2] - before[2]) / dt;
  ends[2] = Math.ceil((now[2] + speed * WEAVE_REST_MS * 0.42) / TURN - 0.001) * TURN;
  const go = (i: number) => {
    const v = (now[i] - before[i]) / dt;
    return (2 * r - 3 * q + 1) * now[i] + (r - 2 * q + p) * v * WEAVE_REST_MS + (3 * q - 2 * r) * ends[i];
  };
  return [Math.max(0, go(0)), Math.min(1, go(1)), go(2)];
}

/** The loading drawing for one [start, end, angle], a touch smaller while the threads are loose. */
export function weaveLoop(pose: readonly [number, number, number]): string {
  'worklet';
  const [s, e, angle] = pose;
  return weavePath({ s: [s, s, s], e: [e, e, e], width: WEAVE_WIDTH, angle, scale: 0.94 * (1 - 0.12 * s), y: 50 });
}

/** How long the opening takes to weave the logo, in milliseconds. */
export const WEAVE_OPEN_MS = 1000;

/** The opening, `t` milliseconds in: three fine lines grow, weave over and under each other and thicken into the logo in one slow turn. */
export function weaveOpening(t: number): string {
  'worklet';
  const s: number[] = [];
  const e: number[] = [];
  for (let k = 0; k < 3; k++) {
    const q = soft(part(t, k * 45, 780 + k * 45));
    s.push(0.62 * (1 - q));
    e.push(0.62 + 0.38 * q);
  }
  const width = 1.6 + (WEAVE_WIDTH - 1.6) * soft(part(t, 160, WEAVE_OPEN_MS - 60));
  return weavePath({ s, e, width, angle: -TURN * (1 - part(t, 0, WEAVE_OPEN_MS)) ** 3, scale: 1, y: CY });
}
