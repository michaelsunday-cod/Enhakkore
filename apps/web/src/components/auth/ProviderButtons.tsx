import { PROVIDER_MARKS, type SignInProviderId } from '@enhakkore/shared';

/** Another way to sign in, with the function that really does it. */
export interface SignInProvider {
  id: SignInProviderId;
  start: () => Promise<void>;
}

/**
 * Google and Apple, once they work. Empty on purpose: the owner's credentials do not exist yet
 * and the server has no route for them, and a button that does nothing must never be shown.
 * The app has the same list (apps/native/src/features/auth/providers.ts).
 */
export const SIGN_IN_PROVIDERS: SignInProvider[] = [];

/** "or continue with", then Google and Apple side by side. Nothing at all while neither works. */
export function ProviderButtons({ providers, disabled, onError }: { providers: SignInProvider[]; disabled?: boolean; onError: (message: string) => void }) {
  if (!providers.length) return null;
  return (
    <>
      <div className="my-4 flex items-center gap-3 text-[0.8125rem] text-[#5d6474]"><span className="h-px flex-1 bg-[#e9e4da]" />or continue with<span className="h-px flex-1 bg-[#e9e4da]" /></div>
      <div className="flex gap-2">
        {providers.map((p) => {
          const mark = PROVIDER_MARKS[p.id];
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              aria-label={p.id === 'google' ? 'Continue with Google' : 'Continue with Apple'}
              onClick={() => p.start().catch(() => onError('That did not work. Try again, or use your email.'))}
              className="inline-flex h-12 flex-1 items-center justify-center rounded-full border border-[#d8d0c2] bg-white text-[#07090f] transition hover:bg-[#f7f4ee] disabled:opacity-60"
            >
              <svg width="22" height="22" viewBox={mark.viewBox} aria-hidden>
                {mark.paths.map((path) => <path key={path.d} d={path.d} fill={path.fill ?? 'currentColor'} />)}
              </svg>
            </button>
          );
        })}
      </div>
    </>
  );
}
