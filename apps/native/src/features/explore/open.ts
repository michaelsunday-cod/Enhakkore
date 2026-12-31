import { router } from 'expo-router';

/** Explore, on its Communities section: where a community can be found and joined. */
export function findCommunities() {
  router.navigate({ pathname: '/', params: { tab: 'communities', at: String(Date.now()) } } as never);
}
