import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { api, client } from '@/core/api';
import { tokenStore } from '@/core/session/tokenStore';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { keptVote } from '@/features/voting/pendingVote';

/**
 * A visitor opens a vote from its link, chooses, signs in and is brought back to the same vote with the
 * choice still there. Real routes, guards, session and kept choice; only the network and the opening are stubbed.
 */
jest.mock('@/core/api', () => {
  (globalThis as { fetch: unknown }).fetch = () => Promise.reject(new TypeError('Network request failed'));
  return jest.requireActual('@/core/api');
});
jest.mock('@/ui/BrandIntro', () => {
  const { useEffect } = jest.requireActual('react');
  return { BrandIntro: ({ onDone }: { onDone: () => void }) => { useEffect(() => onDone(), [onDone]); return null; } };
});
jest.setTimeout(30_000);

const user = {
  id: 'm1', name: 'Sample Member', email: 'sample@example.com', role: 'TRAVELER', status: 'ACTIVE', avatarUrl: null, country: 'Tanzania', city: null, bio: null, createdAt: '2026-12-14T00:00:00.000Z',
  organizerId: null, phone: null, headline: null, interests: ['Football', 'Hiking', 'Gaming'], activityPrefs: [], profileVisibility: 'MEMBERS', username: 'sample', coverImage: null, profileFields: {},
  nearbyMode: 'OFF', locale: 'en', notificationPrefs: {}, dateOfBirth: '1995-05-10',
};
const vote = {
  campaign: {
    id: 'v1', slug: 'next-hike', title: 'Where should we hike?', summary: null, description: null, rules: 'One vote.', coverImage: null, organiserName: 'Sample', category: null, country: null, opensAt: '2026-12-01T09:00:00Z', closesAt: '2030-01-20T09:00:00Z',
    phase: 'OPEN', voteRule: 'ONE_PER_ACCOUNT', allowance: 1, allowanceDaily: false, ruleText: '', eligibility: [], resultsVisibility: 'LIVE', disclaimer: 'Made by a member.', byMember: true, kind: 'QUESTION', cancelled: false, privacyNote: null,
  },
  candidates: ['Hills', 'Coast'].map((name, i) => ({ id: `q${i}`, number: String(i), name, photo: null, bio: null, category: null, details: {}, username: null })),
  results: { state: 'HIDDEN', reason: '' },
  viewer: null,
};
const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await jest.advanceTimersByTimeAsync(50); }); };

beforeEach(() => {
  setStoreForTests(memoryStore());
  jest.spyOn(api.auth, 'renew').mockResolvedValue({ token: 'header.payload.signature' } as never);
  jest.spyOn(client, 'get').mockImplementation(((path: string) => (path.startsWith('/voting/next-hike') ? Promise.resolve(vote) : Promise.reject(new TypeError('offline')))) as never);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('choose signed out, sign in, and be back on the vote with the choice kept and nothing sent', async () => {
  const put = jest.spyOn(client, 'put').mockResolvedValue({} as never);
  await tokenStore.set(null);
  const app = await renderRouter('app', { initialUrl: '/voting/next-hike' });
  await settle();
  expect(app.getPathname()).toBe('/voting/next-hike');
  await fireEvent.press(screen.getAllByTestId('vote-option')[1]!);
  await fireEvent.press(screen.getByTestId('vote-sign-in'));
  await settle();
  expect(app.getSegments()[0]).toBe('(auth)');

  const session = { user: { ...user, permissions: [], organiserSections: [], adminRoleName: null, adminScope: 'ALL' } };
  jest.spyOn(api.auth, 'session').mockResolvedValue(session as never);
  jest.spyOn(api.auth, 'login').mockResolvedValue({ token: 'header.payload.signature', user } as never);
  await fireEvent.changeText(screen.getByLabelText(/Email/), 'sample@example.com');
  await fireEvent.changeText(screen.getByLabelText(/^Password/), 'a-long-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await settle();
  await settle();
  expect(app.getPathname()).toBe('/voting/next-hike');
  expect(screen.getAllByTestId('vote-option')[1]!.props.accessibilityState.checked).toBe(true);
  expect(put).not.toHaveBeenCalled();
  expect(keptVote('next-hike')).toEqual({ '': 'q1' });
});
