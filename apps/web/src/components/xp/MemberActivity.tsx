'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ActivityDetails, type ActivityResponse } from './ActivityDetails';

/**
 * An activity of a private community. The server page never has it, because nobody is signed in there,
 * so it is asked for again as the member. The API decides who may see it; everyone else keeps the fallback.
 */
export function MemberActivity({ fallback }: { fallback: ReactNode }) {
  const { slug } = useParams<{ slug: string }>();
  const { status } = useSession();
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (status !== 'authenticated') { setData(null); setAsked(false); return; }
    let current = true;
    api.get<ActivityResponse>(`/public/activities/${slug}`)
      .then((r) => { if (current) setData(r); })
      .catch(() => { if (current) setData(null); })
      .finally(() => { if (current) setAsked(true); });
    return () => { current = false; };
  }, [status, slug]);
  if (data) return <ActivityDetails slug={slug} data={data} />;
  if (status === 'loading' || (status === 'authenticated' && !asked)) return <p className="px-5 py-16 text-center text-sm text-[#5d6474]" role="status">Loading…</p>;
  return <>{fallback}</>;
}
