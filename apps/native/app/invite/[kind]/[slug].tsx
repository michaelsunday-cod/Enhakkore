import { inviteTarget } from '@enhakkore/shared';
import { useLocalSearchParams } from 'expo-router';
import { InviteScreen } from '@/features/invite/InviteScreen';

export default function Invite() {
  const { kind, slug, invite } = useLocalSearchParams<{ kind: string; slug: string; invite?: string }>();
  const target = inviteTarget(String(kind), String(slug), typeof invite === 'string' ? `invite=${encodeURIComponent(invite)}` : '');
  return <InviteScreen key={`${kind}/${slug}`} target={target} />;
}
