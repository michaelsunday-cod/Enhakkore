/**
 * The Enhakkore mark, "the meeting tree" (chosen by the owner on 30 December 2026): people
 * gathered under one shade tree, and one more stepping in. One colour, no gradient. The app and
 * the website draw it from here, so it is the same shape everywhere. On a 100 by 100 grid.
 */
export const MARK_VIEWBOX = '0 0 100 100';
/** The shade of the tree, with a round bite that leaves room for the person in the middle. */
export const MARK_CANOPY = 'M14 54A9 9 0 0 1 5 45C5 21 28 12 50 12S95 21 95 45A9 9 0 0 1 86 54H67.04A17.5 17.5 0 0 0 32.96 54Z';
/** Two people already there (left, right), then the one stepping in. */
export const MARK_PEOPLE = [
  { id: 'left', cx: 21, cy: 77, r: 11.5 },
  { id: 'right', cx: 79, cy: 77, r: 11.5 },
  { id: 'middle', cx: 50, cy: 58, r: 11.5 },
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
