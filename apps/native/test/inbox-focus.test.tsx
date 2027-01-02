/* The chat lists reload only while Chats is on screen, and once on coming back. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useInbox } from '@/features/chats/inbox';

/** Each screen's focus, moved by hand. */
const mockFocus = { on: true, listeners: new Set<() => void>() };
jest.mock('expo-router', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    useFocusEffect: (run: () => void | (() => void)) => {
      const [on, setOn] = useState(mockFocus.on);
      useEffect(() => {
        const l = () => setOn(mockFocus.on);
        mockFocus.listeners.add(l);
        return () => void mockFocus.listeners.delete(l);
      }, []);
      useEffect(() => (on ? run() : undefined), [on, run]);
    },
  };
});
let mockChanged: (() => void) | null = null;
jest.mock('@/core/realtime', () => ({ watchInbox: (f: () => void) => { mockChanged = f; return () => { mockChanged = null; }; } }));
const mockChats = { direct: jest.fn(), groups: jest.fn(), tripGroups: jest.fn() };
jest.mock('@/core/api', () => ({ get api() { return { chats: mockChats }; } }));

let client: QueryClient;
let seen: ReturnType<typeof useInbox>;
const Chats = () => { seen = useInbox(); return null; };
const wrap = (ui: ReactNode) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
const requests = () => mockChats.direct.mock.calls.length + mockChats.groups.mock.calls.length + mockChats.tripGroups.mock.calls.length;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const focus = async (on: boolean) => {
  await act(async () => { mockFocus.on = on; mockFocus.listeners.forEach((l) => l()); });
  await settle();
};
const change = async () => { await act(async () => mockChanged?.()); await settle(); };
const title = (name: string) => ({ items: [{ id: 'd1', member: { id: 'u', name, avatarUrl: null }, requestStatus: 'ACCEPTED', incomingRequest: false, unread: 0, muted: false, lastMessage: null, updatedAt: '2026-12-20T09:00:00Z' }] });

beforeEach(async () => {
  jest.clearAllMocks();
  mockFocus.on = true;
  mockFocus.listeners.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockChats.direct.mockImplementation(async (box: string) => (box === 'all' ? title('Before') : { items: [] }));
  mockChats.groups.mockResolvedValue({ items: [] });
  mockChats.tripGroups.mockResolvedValue({ items: [] });
  await render(wrap(<Chats />));
  await waitFor(() => expect(seen.personal).toHaveLength(1));
  await settle();
  mockChats.direct.mockClear();
  mockChats.groups.mockClear();
  mockChats.tripGroups.mockClear();
});
afterEach(() => client.clear());

describe('the chat lists reload only while Chats is on screen', () => {
  it('a change reloads the four lists while Chats is on screen', async () => {
    await change();
    expect(requests()).toBe(4);
  });

  it('ten changes while away ask the server for nothing, and the saved list stays', async () => {
    await focus(false);
    for (let i = 0; i < 10; i += 1) await change();
    expect(requests()).toBe(0);
    expect(seen.personal[0]!.title).toBe('Before');
  });

  it('reading a message or a phone alert elsewhere does not reload the hidden lists', async () => {
    await focus(false);
    await act(async () => { await client.invalidateQueries({ queryKey: ['chats', 'direct'] }); });
    await act(async () => { await client.invalidateQueries({ queryKey: ['chats'] }); });
    await settle();
    expect(requests()).toBe(0);
  });

  it('coming back reloads each list once and shows what arrived', async () => {
    await focus(false);
    await change();
    mockChats.direct.mockImplementation(async (box: string) => (box === 'all' ? title('After') : { items: [] }));
    await focus(true);
    expect(requests()).toBe(4);
    expect(seen.personal[0]!.title).toBe('After');
    await change();
    expect(requests()).toBe(8);
  });

  it('coming back shows the saved list while the new one loads', async () => {
    await focus(false);
    await change();
    mockChats.direct.mockImplementation(() => new Promise(() => undefined));
    await focus(true);
    expect(seen.personal[0]!.title).toBe('Before');
    expect(seen.waitingFor('personal')).toBe(false);
  });
});
