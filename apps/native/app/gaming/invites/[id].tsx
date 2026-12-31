import { useLocalSearchParams } from 'expo-router';
import { GameInviteScreen } from '@/features/gaming/InviteScreen';
import { one } from '@/features/gaming/logic';

export default function GamingInvite() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = one(params.id) ?? '';
  return <GameInviteScreen key={id} id={id} />;
}
