import NotFound from '@/app/not-found';
import { PublicShell } from '@/components/layout/PublicShell';
import { MemberActivity } from '@/components/xp/MemberActivity';

/** Not listed for visitors. A signed-in member of the private community it belongs to still gets the page. */
export default function ActivityNotFound() {
  return (
    <PublicShell app footer={false}>
      <MemberActivity fallback={<NotFound />} />
    </PublicShell>
  );
}
