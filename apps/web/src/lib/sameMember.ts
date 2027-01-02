/** The signed-in member's own details, kept on their device so pages open without waiting for the API. */
export const USER_CACHE_KEY = 'enhakkore.session-user';
/** A short fingerprint of the sign-in token (not the token itself), to match the saved details to it. */
export const tokenKey = (token: string | null) => {
  if (!token) return '';
  let h = 0;
  for (let i = 0; i < token.length; i++) h = (h * 31 + token.charCodeAt(i)) | 0;
  return `${token.length}:${h}`;
};

/**
 * For a page left open in a tab: is the member it was opened for still the one signed in on this
 * browser? The same sign-in, or a new one of the same member (they changed their password in another tab).
 */
export function sameMember(memberId: string | null | undefined, openedWith: string | null, token: string | null): boolean {
  if (!memberId || !token) return false;
  let kept: { user?: { id?: string }; key?: string } | null = null;
  try {
    kept = JSON.parse(window.localStorage.getItem(USER_CACHE_KEY) ?? 'null');
  } catch {
    /* storage unavailable: only the sign-in itself can tell */
  }
  // Someone else signed in from another tab before this page was opened: the sign-in is the same one, but not theirs.
  if (kept?.user?.id && kept.user.id !== memberId) return false;
  return token === openedWith || (kept?.user?.id === memberId && kept.key === tokenKey(token));
}
