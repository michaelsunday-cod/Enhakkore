import { useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { takeVotePath } from '../voting/pendingVote';
import { takeInvite } from './pending';

/**
 * Mounted once the member is in (account made, interests done): back to the invitation, or the vote, they came for.
 * It waits for the tabs to be showing, so the page under the invitation is there to go back to.
 */
export function InviteBridge() {
  const router = useRouter();
  const ready = !!useRootNavigationState()?.key;
  const home = (useSegments() as string[])[0] === '(tabs)';
  useEffect(() => {
    if (!ready || !home) return;
    const path = takeInvite() ?? takeVotePath();
    if (path) router.push(path as never);
  }, [router, ready, home]);
  return null;
}
