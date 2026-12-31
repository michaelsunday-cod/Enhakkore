import type { SaveType } from '@enhakkore/api-client';
import { useSession } from '@/core/session/SessionProvider';
import { useSavedIds, useToggleSaved } from '@/features/explore/data';

export interface SaveState {
  on: boolean;
  toggle: () => void;
}

/** The heart of a place or a trip: whether it is saved and how to change that. Nothing when signed out. */
export function useSaveItem(type: SaveType): (id: string) => SaveState | undefined {
  const { status } = useSession();
  const saved = useSavedIds();
  const toggle = useToggleSaved();
  return (id) => (status === 'signedIn' ? { on: (saved.data ?? []).includes(`${type}:${id}`), toggle: () => toggle.mutate({ type, id }) } : undefined);
}
