import { useLocalSearchParams } from 'expo-router';
import { MyExperiencesScreen } from '@/features/account/MyExperiencesScreen';
import { EXPERIENCE_TABS } from '@/features/account/records';

export default function ExperiencesRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <MyExperiencesScreen tab={EXPERIENCE_TABS.find((key) => key === tab)} />;
}
