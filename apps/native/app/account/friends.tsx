import { router, useLocalSearchParams } from 'expo-router';
import { FRIENDS_TABS } from '@/features/members/data';
import { FriendsScreen } from '@/features/members/FriendsScreen';

/** /account/friends, or ?tab=requests from a friend-request notification. */
export default function Friends() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <FriendsScreen open={FRIENDS_TABS.find((x) => x === tab)} onOpened={() => router.setParams({ tab: undefined })} />;
}
