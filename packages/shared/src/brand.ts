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

/** One flat shape of a drawn person, on an 80 by 80 grid. */
export type FaceShape =
  | { k: 'path'; d: string; fill: string }
  | { k: 'circle'; cx: number; cy: number; r: number; fill: string }
  | { k: 'line'; d: string; stroke: string };

const INK = '#1B120D';
const HEAD = 'M24 37A16 19 0 1 1 56 37A16 19 0 1 1 24 37Z';
const NECK = 'M33 55A7 7 0 0 1 47 55V58A7 7 0 0 1 33 58Z';
const BODY = 'M10 84C10 64 24 60 40 60S70 64 70 84Z';

function face(ground: string, skin: string, clothes: string, behind: FaceShape[], front: FaceShape[]): FaceShape[] {
  return [
    { k: 'path', d: 'M0 0H80V80H0Z', fill: ground },
    ...behind,
    { k: 'path', d: BODY, fill: clothes },
    { k: 'path', d: NECK, fill: skin },
    { k: 'path', d: HEAD, fill: skin },
    ...front,
    { k: 'circle', cx: 34, cy: 37, r: 1.9, fill: INK },
    { k: 'circle', cx: 46, cy: 37, r: 1.9, fill: INK },
    { k: 'line', d: 'M34 45Q40 50.5 46 45', stroke: INK },
  ];
}

/** Six drawn people for the Get started ring. They are drawings: never real members. */
export const WELCOME_FACES: FaceShape[][] = [
  face('#CFE5F5', '#7A4A2B', '#F2B632', [{ k: 'circle', cx: 40, cy: 29, r: 25, fill: '#17100C' }], []),
  face('#FFD9C2', '#5B3520', '#2D6CDF', [], [{ k: 'path', d: 'M23 34C23 18 32 13 40 13S57 18 57 34C54 26 49 24 40 24S26 26 23 34Z', fill: '#17100C' }]),
  face('#E4E0F7', '#8D5A36', '#D6455D', [{ k: 'path', d: 'M17 74C13 40 18 9 40 9S67 40 63 74Z', fill: '#D6455D' }], []),
  face('#F7D774', '#6B4027', '#FFFFFF', [], [{ k: 'path', d: 'M22 31C22 17 31 12 40 12S58 17 58 31Z', fill: '#1F7A5A' }, { k: 'path', d: 'M38.5 27H63.5A2.5 2.5 0 0 1 63.5 32H38.5A2.5 2.5 0 0 1 38.5 27Z', fill: '#1F7A5A' }]),
  face('#D5EFDC', '#C58A5E', '#7A4FD0', [{ k: 'circle', cx: 40, cy: 10, r: 9, fill: '#2A1A12' }], [{ k: 'path', d: 'M22 36C22 18 31 14 40 14S58 18 58 36C53 27 47 25 40 25S27 27 22 36Z', fill: '#2A1A12' }]),
  face('#D3E3FF', '#4C2B1A', '#EF7D3C', [], [
    { k: 'path', d: 'M24 36C24 54 32 58 40 58S56 54 56 36C52 43 48 44 40 44S28 43 24 36Z', fill: '#120C09' },
    { k: 'path', d: 'M24 31C25 18 32 14 40 14S55 18 56 31C50 24 30 24 24 31Z', fill: '#120C09' },
  ]),
];

/**
 * What people can do inside Enhakkore, one after another in the Get started ring: the picture in
 * the middle and one small badge for each of the six people. `photo` is a real picture from
 * Enhakkore's own Mkuranga day, used where there is one.
 */
export const WELCOME_SCENES = [
  { id: 'sports', label: 'Sports & fitness', emoji: '⚽', badges: ['⚽', '🏀', '🏃', '🚴', '🏊', '💪'], photo: null },
  { id: 'goingOut', label: 'Going out', emoji: '🎤', badges: ['🎤', '🎉', '🎂', '🍲', '💃', '🎬'], photo: null },
  { id: 'travel', label: 'Travel', emoji: '✈️', badges: ['✈️', '🦁', '🏖️', '⛰️', '🚌', '📷'], photo: 'travelling' },
  { id: 'gaming', label: 'Gaming', emoji: '🎮', badges: ['🎮', '🏆', '🎯', '🕹️', '🔥', '🎧'], photo: null },
  { id: 'study', label: 'Study groups', emoji: '📚', badges: ['📚', '🩺', '💻', '🎨', '🗣️', '✏️'], photo: null },
  { id: 'giving', label: 'Giving back', emoji: '🤝', badges: ['🤝', '🍽️', '💧', '🌱', '❤️', '🎒'], photo: 'together' },
] as const;
/** How long each scene stays, and how long the ring takes to spin open (milliseconds). */
export const WELCOME_SCENE_MS = 2600;
export const WELCOME_SPIN_MS = 1500;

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
