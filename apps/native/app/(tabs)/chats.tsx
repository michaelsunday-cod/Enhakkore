import { router, useLocalSearchParams } from 'expo-router';
import { INBOX_TABS, InboxScreen } from '@/features/chats/InboxScreen';

/** /chats, or ?tab=activities from a trip and ?tab=requests from a message-request notification. */
export default function Screen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <InboxScreen open={INBOX_TABS.find((x) => x === tab)} onOpened={() => router.setParams({ tab: undefined })} />;
}
