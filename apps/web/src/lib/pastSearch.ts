'use client';

import { useLayoutEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { getToken } from './api';
import { LEFT_BEHIND_CLEARED, SIGN_IN_ROUND_KEY } from './leftBehind';

/**
 * A search is part of the page address, so Back would run it again after its member has signed out. Each
 * address a signed-in member searches from is marked with a number for that sign-in (nothing about them);
 * once the sign-in has ended, the page opens without the search. Visitors' searches and shared links have no mark.
 */
const MARK = 'enhSignInRound';

const round = () => {
  try { return window.localStorage.getItem(SIGN_IN_ROUND_KEY) ?? '0'; } catch { return '0'; }
};

/** The address on show was searched from during a sign-in that has ended. */
export function fromEndedSignIn(signedIn: boolean): boolean {
  const mark = (window.history.state as Record<string, unknown> | null)?.[MARK];
  return mark !== undefined && (!signedIn || mark !== round());
}

export function markSearch(signedIn: boolean): void {
  const state = (window.history.state ?? {}) as Record<string, unknown>;
  if (signedIn && state[MARK] !== round()) window.history.replaceState({ ...state, [MARK]: round() }, '');
}

/** The words searched for in the address. Until `ready`, nothing is loaded for them. */
export function useSearchWords(): { q: string; ready: boolean } {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const words = params.get('q') ?? '';
  const [checked, setChecked] = useState('');
  useLayoutEffect(() => {
    if (!words) return setChecked('');
    const check = () => {
      if (!fromEndedSignIn(!!getToken())) {
        markSearch(!!getToken());
        return setChecked(words);
      }
      setChecked('');
      const rest = new URLSearchParams(params.toString());
      rest.delete('q');
      router.replace(`${pathname}${rest.size ? `?${rest}` : ''}`, { scroll: false });
    };
    check();
    // Signed out on this page, or the browser brought the whole page back as it was.
    window.addEventListener(LEFT_BEHIND_CLEARED, check);
    window.addEventListener('pageshow', check);
    return () => {
      window.removeEventListener(LEFT_BEHIND_CLEARED, check);
      window.removeEventListener('pageshow', check);
    };
  }, [words, params, pathname, router]);
  return { q: checked === words ? words : '', ready: checked === words };
}
