import { useLocalSearchParams } from 'expo-router';
import { ExploreScreen } from '@/features/explore/ExploreScreen';

export default function Screen() {
  const { tab, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  return <ExploreScreen open={tab} asked={at} />;
}
