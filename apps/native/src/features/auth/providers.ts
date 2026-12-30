import type { SignInProviderId } from '@enhakkore/shared';

/** Another way to sign in, with the function that really does it. */
export interface SignInProvider {
  id: SignInProviderId;
  start: () => Promise<void>;
}

/**
 * Google and Apple, once they work. The list is empty on purpose: the owner's Google and Apple
 * credentials do not exist yet and the server has no route for them, and a button that does
 * nothing must never be shown. The sign-in page draws a button for each entry, so adding a
 * working one here is all the page needs.
 */
export const SIGN_IN_PROVIDERS: SignInProvider[] = [];
