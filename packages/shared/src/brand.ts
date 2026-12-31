/**
 * The Enhakkore mark, the Weave: three identical threads going over and under each other, so
 * people, places and giving back hold together. One colour, on any ground. The app, the website
 * and the icon files all draw from these paths; the same threads move in weave.ts.
 */
export const MARK_VIEWBOX = '4 4 92 92';
export const MARK_THREADS = [
  'M42.25 63.13C49.89 64.21 57.89 63.66 65.19 61.54C72.49 59.41 79.08 55.74 84.09 51.00C89.10 46.26 92.53 40.43 93.63 34.34C94.72 28.25 93.28 21.88 89.50 17.17C85.71 12.47 79.84 9.61 73.50 8.97C67.15 8.32 60.28 9.77 53.87 12.98C57.56 15.66 61.13 18.86 64.36 22.47C68.56 21.25 72.37 21.34 75.11 22.24C77.86 23.13 79.54 24.67 80.46 26.56C81.39 28.45 81.62 30.91 80.63 33.88C79.64 36.85 77.35 40.21 73.79 43.11C70.23 46.00 65.43 48.40 60.09 49.72C54.74 51.04 48.86 51.29 43.33 50.41C41.97 54.88 41.67 59.35 42.25 63.13Z',
  'M36.92 27.05C32.16 33.13 28.65 40.33 26.83 47.71C25.02 55.10 24.90 62.64 26.51 69.35C28.11 76.06 31.44 81.95 36.17 85.94C40.89 89.93 47.13 91.87 53.10 90.95C59.06 90.02 64.47 86.37 68.20 81.19C71.94 76.02 74.11 69.35 74.54 62.19C70.37 64.05 65.82 65.54 61.07 66.53C60.03 70.78 58.05 74.03 55.90 75.96C53.76 77.89 51.59 78.58 49.49 78.43C47.38 78.29 45.14 77.25 43.06 74.91C40.99 72.58 39.22 68.91 38.49 64.37C37.76 59.84 38.09 54.50 39.61 49.20C41.14 43.91 43.86 38.70 47.39 34.35C44.20 30.93 40.49 28.44 36.92 27.05Z',
  'M70.83 40.48C67.95 33.31 63.47 26.67 57.98 21.41C52.49 16.15 46.02 12.27 39.41 10.31C32.80 8.34 26.03 8.28 20.21 10.38C14.39 12.48 9.59 16.91 7.41 22.54C5.23 28.16 5.69 34.68 8.30 40.50C10.91 46.32 15.60 51.54 21.59 55.49C22.06 50.95 23.05 46.26 24.57 41.66C21.41 38.63 19.58 35.28 18.98 32.46C18.38 29.64 18.87 27.41 20.05 25.67C21.23 23.92 23.25 22.49 26.31 21.86C29.37 21.23 33.43 21.54 37.72 23.17C42.01 24.81 46.48 27.76 50.30 31.73C54.12 35.70 57.27 40.67 59.28 45.89C63.83 44.84 67.85 42.87 70.83 40.48Z',
] as const;

/** The middle line of each thread, for drawing the mark on with CSS. */
export const WEAVE_LINES = [
  'M32.05 53.84C39.07 56.72 47.34 57.88 55.26 57.02C63.19 56.17 70.71 53.30 76.38 49.15C82.06 44.99 85.85 39.58 87.13 34.30C88.41 29.02 87.16 23.92 83.84 20.37C80.52 16.82 75.16 14.87 69.03 15.22C62.91 15.57 56.08 18.23 50.07 22.87',
  'M50.07 22.87C44.06 27.50 38.92 34.09 35.70 41.38C32.48 48.66 31.20 56.61 31.96 63.60C32.73 70.59 35.51 76.59 39.45 80.33C43.38 84.08 48.42 85.56 53.15 84.45C57.88 83.35 62.26 79.68 65.02 74.20C67.78 68.72 68.89 61.48 67.88 53.96',
  'M67.88 53.96C66.87 46.44 63.74 38.69 59.04 32.26C54.33 25.82 48.09 20.74 41.65 17.91C35.22 15.07 28.64 14.49 23.42 16.02C18.21 17.56 14.41 21.18 13.00 25.83C11.59 30.48 12.59 36.10 15.95 41.23C19.31 46.36 25.03 50.95 32.05 53.84',
] as const;

/** The ground of the icon, the launch screen and the opening, in every theme. */
export const BRAND_GROUND = '#0A0A0A';
export const BRAND_ON_GROUND = '#FFFFFF';

/**
 * What people do together on Enhakkore, one glass bubble each on Get started. Every bubble has its own
 * picture (`<id>.webp`, faces softened) in apps/web/public/welcome and
 * apps/native/assets/images/welcome, over one blurred ground (`ground.webp`). The pictures were supplied
 * by the owner for this page. The words say what the picture shows, never a number or a promise.
 */
export const WELCOME_SCENES = [
  { id: 'meet', label: 'Meet-ups', text: 'Say hello to new people near you.' },
  { id: 'travel', label: 'Group trips', text: 'See new places together.' },
  { id: 'giving', label: 'Charity & impact', text: 'Spend a day helping a community.' },
  { id: 'goingOut', label: 'Going out', text: 'Good food and good company.' },
  { id: 'community', label: 'Communities', text: 'Find people who like what you like.' },
] as const;
export type WelcomeSceneId = (typeof WELCOME_SCENES)[number]['id'];
/** Where each bubble rests: its middle and its size, as parts of a square. It never changes place with another. */
export const WELCOME_SEATS: Record<WelcomeSceneId, { x: number; y: number; size: number }> = {
  meet: { x: 0.27, y: 0.24, size: 0.42 },
  travel: { x: 0.74, y: 0.27, size: 0.36 },
  giving: { x: 0.79, y: 0.69, size: 0.34 },
  goingOut: { x: 0.46, y: 0.6, size: 0.3 },
  community: { x: 0.2, y: 0.77, size: 0.32 },
};
/** Where a bubble comes forward to while its words are shown. */
export const WELCOME_ZOOM = { x: 0.5, y: 0.5, size: 0.84 } as const;
/** How long a bubble stays forward with its words, how long all of them rest before the next, and how long the opening takes (milliseconds). */
export const WELCOME_SCENE_MS = 2800;
export const WELCOME_REST_MS = 1100;
export const WELCOME_SPIN_MS = 1500;
/** Every turn has two halves: forward with words, then back at rest without them. */
export const welcomeTurn = (step: number) => ({ index: Math.floor(step / 2) % WELCOME_SCENES.length, zoomed: step % 2 === 1 });

/** The other ways to sign in. Their marks are drawn exactly as Google and Apple publish them. */
export type SignInProviderId = 'google' | 'apple';
export const PROVIDER_MARKS: Record<SignInProviderId, { viewBox: string; paths: { d: string; fill: string | null }[] }> = {
  google: {
    viewBox: '0 0 48 48',
    paths: [
      { fill: '#EA4335', d: 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z' },
      { fill: '#4285F4', d: 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z' },
      { fill: '#FBBC05', d: 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z' },
      { fill: '#34A853', d: 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z' },
    ],
  },
  // Null: the words' own colour, black on light and white on dark.
  apple: {
    viewBox: '0 0 24 24',
    paths: [
      { fill: null, d: 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701z' },
    ],
  },
};
