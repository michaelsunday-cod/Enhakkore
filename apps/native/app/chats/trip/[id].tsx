import { useLocalSearchParams } from 'expo-router';
import { ThreadScreen } from '@/features/chats/ThreadScreen';

/** The chat of the people on one trip departure. */
export default function TripChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ThreadScreen key={id} kind="trip" id={String(id)} />;
}
