'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { safeNext } from '@/lib/safeNext';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { markWelcomeSkipped } from '@/lib/welcome';
import { Select } from '@/components/ui/Select';
import { COUNTRIES } from '@enhakkore/shared';
import { WelcomeGround, WelcomeRing, useWelcomeSteps } from './WelcomeRing';

/** The black both Get Started steps stand on, the same as sign-in. */
export const WELCOME_BG = 'brand-ground th-dark';
/** The wide Continue button: the site's main button, label centred, arrow at the end. */
export const CONTINUE = 'relative mt-3 inline-flex min-h-[3.25rem] w-full items-center justify-center rounded-xl bg-acacia-600 text-[1.02rem] font-bold text-white disabled:opacity-60';
/** A quiet surface on the black. */
export const GLASS = 'bg-white/[0.1] ring-1 ring-white/20';

/**
 * Get Started, first screen after sign-up: pictures of real days out take turns in the
 * middle, each over its own blurred background with words that say what it shows, then Next (choose interests) or Skip.
 */
export function GetStarted() {
  const router = useRouter();
  const params = useSearchParams();
  const { status, user, refresh } = useSession();
  const scenes = useWelcomeSteps();
  // Where the member is: chosen here (or found from the phone's location), used for "Around you".
  const [place, setPlace] = useState({ country: '', city: '' });
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied' | 'failed' | 'found'>('idle');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (user && (user.country || user.city)) setPlace((p) => (p.country ? p : { country: user.country ?? '', city: user.city ?? '' })); }, [user]);
  const useCurrentLocation = () => {
    if (!('geolocation' in navigator)) return setLocating('failed');
    setLocating('busy');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          // Only the nearest town is kept, never the exact position.
          const found = await api.get<{ country: string; city: { name: string } }>(`/public/geo/nearest?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
          setPlace({ country: COUNTRIES.find((c) => c.code === found.country)?.name ?? found.country, city: found.city.name });
          setLocating('found');
        } catch { setLocating('failed'); }
      },
      (err) => setLocating(err.code === err.PERMISSION_DENIED ? 'denied' : 'failed'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 600000 },
    );
  };
  const getStarted = async () => {
    setSaving(true);
    try {
      if (place.country && (place.country !== user?.country || place.city !== user?.city)) {
        await api.patch('/me', { country: place.country, city: place.city });
        await refresh().catch(() => undefined);
      }
    } catch { /* the location can be set later in the profile */ }
    router.push(`/welcome/interests${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  };
  const next = params.get('next');
  const nextPath = safeNext(next, '/');

  useEffect(() => {
    if (status === 'anonymous') router.replace('/signin?next=/welcome');
  }, [status, router]);

  return (
    <div className={`${WELCOME_BG} relative flex h-[100svh] flex-col overflow-y-auto`}>
      <div className="pointer-events-none fixed inset-0"><WelcomeGround step={scenes.step} /></div>
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <div className="flex justify-end">
          <button type="button" onClick={() => { markWelcomeSkipped(); router.push(nextPath); }} className="min-h-10 rounded-full px-3 text-sm font-semibold text-white hover:underline">Skip</button>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center py-2">
          <h1 className="text-center text-[1.0625rem] font-semibold text-white">Come meet, play &amp; belong</h1>
          <WelcomeRing {...scenes} />
        </div>

        <div className="text-center">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={useCurrentLocation} disabled={locating === 'busy'} className={`inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold text-white disabled:opacity-70 ${GLASS}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="shrink-0"><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
              <span className="truncate">{locating === 'busy' ? 'Finding you…' : locating === 'found' ? [place.city, place.country].filter(Boolean).join(', ') : 'My location'}</span>
            </button>
            <Select aria-label="Country (optional)" value={place.country} onChange={(e) => { setPlace({ country: e.target.value, city: '' }); setLocating('idle'); }} className={`h-11 w-full rounded-full px-4 text-[0.8125rem] font-semibold text-white ${GLASS}`}>
              <option value="">Country</option>
              {COUNTRIES.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}
            </Select>
          </div>
          {(locating === 'denied' || locating === 'failed') && <p role="status" className="mt-1.5 text-[0.72rem] text-white/70">{locating === 'denied' ? 'Location is off. Choose a country, or skip.' : 'Could not find you. Choose a country, or skip.'}</p>}
          <div className="mt-3 flex items-center justify-center gap-1.5" role="img" aria-label="Step 1 of 2"><span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-on-ground)]" /><span className="h-1.5 w-1.5 rounded-full bg-white/30" /></div>
          <button type="button" onClick={getStarted} disabled={saving} className={CONTINUE}>
            <span>{saving ? 'Saving…' : 'Continue'}</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="absolute right-5"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}
