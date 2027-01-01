import type { VoteKind } from './memberVotes';

/**
 * The pictures of the three kinds of vote, drawn once for the website and the app. A vote without a cover of
 * its own shows the one for its kind. Plain SVG text, made here and never from anything a member typed.
 */
const svg = (id: string, colours: string[], body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" preserveAspectRatio="xMidYMin slice" width="100%" height="100%"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${colours.map((c, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="300" height="300" fill="url(#${id})"/>${body}</svg>`;

export const VOTE_ART: Record<VoteKind, string> = {
  LEADERSHIP: svg('vote-lead', ['#1C4E80', '#3D8DBB'], '<path d="M0 214h300v86H0z" fill="#C9884F"/><path d="M0 214h300v12H0z" fill="#E0A468"/><path d="M34 0h30l-10 170H16zM236 0h30l18 170h-38z" fill="#fff" opacity=".1"/><g fill="#FFD166"><path d="M40 40l20 26H20z"/><path d="M92 30l20 26H72z"/><path d="M144 26l20 26h-40z"/><path d="M196 30l20 26h-40z"/><path d="M248 40l20 26h-40z"/></g><circle cx="150" cy="116" r="26" fill="#6A3E28"/><path d="M104 214c0-44 18-66 46-66s46 22 46 66z" fill="#FFF3DF"/><path d="M142 148h16l-8 34z" fill="#D8433B"/><path d="M92 186h116l-12 84h-92z" fill="#7B4A2B"/><path d="M84 176h132v16H84z" fill="#935B36"/><path d="M176 176c4-22-2-30-10-36" fill="none" stroke="#1D2430" stroke-width="4"/><circle cx="164" cy="138" r="7" fill="#1D2430"/>'),
  AWARD: svg('vote-star', ['#4A1259', '#A82C6B', '#F2784B'], '<path d="M110-10 30 300h240L190-10z" fill="#FFE7B0" opacity=".25"/><g fill="#FFD98A"><circle cx="46" cy="60" r="4"/><circle cx="250" cy="46" r="5"/><circle cx="262" cy="130" r="3"/><circle cx="34" cy="150" r="3"/><circle cx="78" cy="106" r="3"/><circle cx="222" cy="92" r="4"/></g><path d="M150 46l21 44 48 6-35 34 9 48-43-23-43 23 9-48-35-34 48-6z" fill="#FFC53D"/><path d="M150 46v109l-43 23 9-48-35-34 48-6z" fill="#FFDB7A"/><path d="M136 168h28l6 54h-40z" fill="#E59F1E"/><path d="M104 222h92v22h-92zM88 244h124v26H88z" fill="#2A1034"/>'),
  QUESTION: svg('vote-ask', ['#F5B945', '#FBE2A0'], '<path d="M0 220h300v80H0z" fill="#4E9F62"/><rect x="142" y="66" width="16" height="190" fill="#7A4B2C"/><path d="M62 82h134l28 26-28 26H62z" fill="#E8553E"/><path d="M238 150H112l-28 26 28 26h126z" fill="#2D6FC4"/>'),
};
