/**
 * A visitor's choices in a vote, kept on this device while they sign in or join. They are never sent or put in
 * a link, and the person still presses Vote afterwards. Forgotten after 24 hours, after voting, or on sign-out.
 */
const PREFIX = 'enh:v:';
const MAX_AGE = 24 * 60 * 60 * 1000;

export function keptChoices(slug: string): Record<string, string> | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + slug);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw) as { t: number; v: Record<string, string> };
    if (Date.now() - t < MAX_AGE && v && typeof v === 'object') return v;
    window.localStorage.removeItem(PREFIX + slug);
  } catch { /* private window */ }
  return null;
}
export function keepChoices(slug: string, choices: Record<string, string>) {
  try { window.localStorage.setItem(PREFIX + slug, JSON.stringify({ t: Date.now(), v: choices })); } catch { /* private window */ }
}
export function forgetChoices(slug?: string) {
  try {
    if (slug) window.localStorage.removeItem(PREFIX + slug);
    else Object.keys(window.localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => window.localStorage.removeItem(k));
  } catch { /* private window */ }
}
