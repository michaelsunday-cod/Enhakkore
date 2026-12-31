import { useLocalSearchParams } from 'expo-router';
import { TripApplyScreen } from '@/features/travel/TripApplyScreen';

export default function TripApply() {
  const { slug, departure } = useLocalSearchParams<{ slug: string; departure?: string }>();
  return <TripApplyScreen key={slug} slug={String(slug)} departure={departure} />;
}
