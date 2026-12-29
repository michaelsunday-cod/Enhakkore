'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { DashboardShell, MEMBER_ROLES, TRAVELLER_NAV } from '@/components/layout/DashboardShell';
import { ActivityWizard } from '@/components/host/ActivityWizard';

function Inner() {
  const router = useRouter();
  // Older links and bookmarks: events have one form, with their own checks.
  const event = useSearchParams().get('kind') === 'event';
  useEffect(() => { if (event) router.replace('/host?group=EVENT'); }, [event, router]);
  if (event) return null;
  return (
    <DashboardShell nav={TRAVELLER_NAV} allow={MEMBER_ROLES} title="Create an activity">
      <ActivityWizard />
    </DashboardShell>
  );
}

export default function NewActivityPage() {
  return <Suspense fallback={null}><Inner /></Suspense>;
}
