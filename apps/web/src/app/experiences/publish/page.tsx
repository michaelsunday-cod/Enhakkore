import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicShell } from '@/components/layout/PublicShell';
import { PageHero } from '@/components/public/Cards';
import { PublishActivityForm } from '@/components/public/PublishActivityForm';
import { SocialIcon } from '@/components/site/SocialIcon';
import { getCatalogue } from '@/lib/public';
import { getSite, waHref } from '@/lib/site';
import { ACTIVITY_REVIEW_SUMMARY } from '@enhakkore/shared';

export const metadata: Metadata = { title: 'Create an experience', description: `Publish your activity on Enhakkore. ${ACTIVITY_REVIEW_SUMMARY}` };

export default async function PublishPage() {
  const [{ settings }, catalogue] = await Promise.all([getSite(), getCatalogue()]);
  const categories = catalogue.categories.filter((item) => item.kind === 'ACTIVITY').map((item) => ({ id: item.id, name: item.name, group: item.group ?? null }));
  return (
    <PublicShell>
      <PageHero kicker="Host & Organise" title="Create an experience" intro={ACTIVITY_REVIEW_SUMMARY} />
      <section className="shell grid gap-8 py-10 lg:grid-cols-[1.5fr_1fr]">
        <div className="rounded-[1.4rem] border border-line bg-white p-5 md:p-8">
          <PublishActivityForm categories={categories} />
        </div>
        <aside className="space-y-4">
          <div className="rounded-[1.2rem] border border-line bg-[color:var(--color-cream)] p-5 text-sm leading-relaxed text-ink-soft">
            <p className="font-bold text-acacia-700">How publishing works</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>You publish. Your activity goes live straight away, on its own page and in Explore.</li>
              <li>The team is told, looks into anything reported, and may contact you.</li>
              <li>Once it is live, you manage it and the people joining from My account → Hosting.</li>
            </ol>
          </div>
          <a href={waHref(settings, 'activityHost')} target="_blank" rel="noreferrer noopener" className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-white font-bold text-acacia-700">
            <SocialIcon platform="whatsapp" size={18} /> Prefer WhatsApp? Host an activity
          </a>
          <p className="text-sm text-ink-soft">Planning an event? <Link href="/host?group=EVENT" className="font-semibold text-acacia-700 underline">Use the event form</Link>.</p>
          <p className="text-xs text-ink-muted">Read the <Link href="/legal/activityRules" className="underline">event and activity rules</Link> first.</p>
        </aside>
      </section>
    </PublicShell>
  );
}
