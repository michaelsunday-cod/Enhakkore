import type { DirectSummary, GroupSummary, TripGroupSummary } from '@enhakkore/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/core/api';
import { watchInbox } from '@/core/realtime';

export type PreviewKind = 'photo' | 'video' | 'voice' | 'file' | 'removed';

const KINDS: Record<string, PreviewKind> = { IMAGE: 'photo', VIDEO: 'video', VOICE: 'voice', AUDIO: 'voice', DOCUMENT: 'file', REMOVED: 'removed' };

/** Private chats name a file in brackets ("[image]"); group chats send the kind itself. */
export function previewKindOf(preview: string | null | undefined, kind?: string | null): PreviewKind | null {
  if (kind) return KINDS[kind] ?? null;
  if (preview === 'Message removed') return 'removed';
  const named = /^\[(image|video|voice|audio|document)\]$/.exec(preview ?? '');
  return named ? KINDS[named[1]!.toUpperCase()]! : null;
}

export interface InboxRow {
  key: string;
  kind: 'direct' | 'group' | 'trip';
  /** Conversation id; null for a group chat nobody has opened yet. */
  id: string | null;
  title: string;
  image: string | null;
  /** Who wrote the last message ("You", a name) or null. */
  author: string | null;
  preview: string | null;
  /** What the last message is when it is not words. */
  previewKind?: PreviewKind | null;
  at: string | null;
  unread: number;
  muted: boolean;
  subjectType?: string;
  subjectId?: string;
  /** Activities & Events rows: when it starts, and where it is in its life. */
  startsAt?: string | null;
  lifecycle?: string | null;
  archived?: boolean;
}

/** Community chats (and the groups in them); every other group chat belongs under Activities & Events. */
export const COMMUNITY_SUBJECTS = ['COMMUNITY', 'GAMING_GROUP'];
export const isCommunityChat = (row: { subjectType?: string }) => !!row.subjectType && COMMUNITY_SUBJECTS.includes(row.subjectType);

export const directRow = (d: DirectSummary): InboxRow => ({
  key: `d-${d.id}`,
  kind: 'direct',
  id: d.id,
  title: d.member.name,
  image: d.member.avatarUrl,
  author: d.lastMessage?.mine ? 'you' : null,
  preview: d.lastMessage?.preview ?? null,
  previewKind: previewKindOf(d.lastMessage?.preview),
  at: d.lastMessage?.createdAt ?? d.updatedAt,
  unread: d.unread,
  muted: d.muted,
});

export const groupRow = (g: GroupSummary): InboxRow => ({
  key: `g-${g.subjectType}-${g.subjectId}`,
  kind: 'group',
  id: g.id,
  title: g.title,
  image: g.image,
  author: g.lastAuthor ?? g.lastMessage?.author.name ?? null,
  preview: g.lastMessage?.body ?? null,
  previewKind: previewKindOf(null, g.lastMessage?.kind),
  at: g.lastMessage?.createdAt ?? null,
  unread: g.unreadCount,
  muted: false,
  subjectType: g.subjectType,
  subjectId: g.subjectId,
  startsAt: g.startsAt ?? null,
  lifecycle: g.lifecycle ?? null,
  archived: g.archived,
});

/** A trip's group chat, listed with the activity and event chats as on the website. */
export const tripRow = (g: TripGroupSummary): InboxRow => ({
  key: `t-${g.id}`,
  kind: 'trip',
  id: g.id,
  title: g.title,
  image: g.heroImage,
  author: g.lastMessage?.author.name ?? null,
  preview: g.lastMessage?.body ?? null,
  previewKind: previewKindOf(null, g.lastMessage?.kind),
  at: g.lastMessage?.createdAt ?? null,
  unread: g.unreadCount,
  muted: false,
  subjectType: 'TRIP',
  startsAt: g.departure?.startDate ?? null,
});

/** Newest first; chats with no messages last. */
export const byRecent = (a: InboxRow, b: InboxRow) => (b.at ?? '').localeCompare(a.at ?? '');

/** The lists of the website's Chats page, refreshed live by the server. */
export const INBOX_BACKUP_MS = 20_000;

export function useInbox() {
  const qc = useQueryClient();
  const [focused, setFocused] = useState(true);
  const onScreen = useRef(true);
  // Live updates come over the socket; this backup check (only while the
  // inbox is on screen and the app is open) covers a silently dropped one.
  // While another screen is in front the lists are not listened to: a change
  // only marks them old, and they reload once when the member comes back.
  const live = { subscribed: focused, staleTime: 5_000, refetchInterval: focused ? INBOX_BACKUP_MS : (false as const), refetchIntervalInBackground: false };
  const direct = useQuery({ queryKey: ['chats', 'direct'], queryFn: () => api.chats.direct('all'), ...live });
  const requests = useQuery({ queryKey: ['chats', 'requests'], queryFn: () => api.chats.direct('requests'), ...live });
  const groups = useQuery({ queryKey: ['chats', 'groups'], queryFn: () => api.chats.groups(), ...live });

  const trips = useQuery({ queryKey: ['chats', 'trips'], queryFn: () => api.chats.tripGroups(), ...live });

  // Coming back to the Chats tab shows what arrived meanwhile.
  useFocusEffect(
    useCallback(() => {
      onScreen.current = true;
      setFocused(true);
      void qc.invalidateQueries({ queryKey: ['chats'], refetchType: 'active' });
      return () => {
        onScreen.current = false;
        setFocused(false);
      };
    }, [qc]),
  );

  useEffect(
    () =>
      watchInbox(() => {
        // Other screens read these lists too, so a change is never forgotten, only loaded later.
        const refetchType = onScreen.current ? 'active' : 'none';
        for (const list of ['direct', 'requests', 'groups', 'trips']) void qc.invalidateQueries({ queryKey: ['chats', list], refetchType });
      }),
    [qc],
  );

  const personal = (direct.data?.items ?? []).filter((d) => d.requestStatus !== 'PENDING' || !d.incomingRequest).map(directRow).sort(byRecent);
  const communities = (groups.data?.items ?? []).map(groupRow).filter(isCommunityChat).sort(byRecent);
  // One row per activity, event or trip (never combined), most recent first.
  const activities = [...(groups.data?.items ?? []).map(groupRow).filter((r) => !isCommunityChat(r)), ...(trips.data?.items ?? []).map(tripRow)].sort(byRecent);
  // What each list still waits for, and why it could not be read: "nothing yet" is only said once that is known.
  const from = { all: [direct, groups, trips], personal: [direct], groups: [groups], activities: [groups, trips], requests: [requests] };
  type List = keyof typeof from;

  return {
    all: [...personal, ...communities, ...activities].sort(byRecent),
    personal,
    groups: communities,
    activities,
    requests: (requests.data?.items ?? []).map(directRow),
    waitingFor: (list: List) => from[list].some((q) => q.isPending),
    /** Only what has nothing saved to show: a failed refresh keeps the list that is there. */
    failedFor: (list: List) => from[list].find((q) => q.isError && !q.data)?.error ?? null,
    refreshing: direct.isFetching || groups.isFetching || trips.isFetching || requests.isFetching,
    refresh: () => Promise.all([direct.refetch(), requests.refetch(), groups.refetch(), trips.refetch()]),
  };
}
