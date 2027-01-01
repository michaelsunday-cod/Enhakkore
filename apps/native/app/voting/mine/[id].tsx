import { useLocalSearchParams } from 'expo-router';
import { ManageVoteScreen } from '@/features/voting/YourVotesScreens';

export default function ManageVoteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ManageVoteScreen key={String(id)} id={String(id)} />;
}
