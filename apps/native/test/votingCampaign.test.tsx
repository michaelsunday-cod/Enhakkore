/* The voting campaign page: places from published totals only, choosing, confirming, and the green tick after the server's answer. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@enhakkore/api-client';
import { initI18n } from '@/core/i18n';
import en from '@/core/i18n/locales/en.json';
import { CampaignScreen } from '@/features/voting/CampaignScreen';
import { standing, type CampaignData, type Candidate } from '@/features/voting/data';

const mockGet = jest.fn();
const mockPost = jest.fn();
let mockStatus = 'signedIn';
jest.mock('@/core/api', () => ({ client: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a) } }));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: mockStatus, user: null }) }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router };
});

const person = (id: string, over: Partial<Candidate> = {}): Candidate => ({ id, number: id.slice(1), name: `Candidate ${id}`, photo: null, bio: null, category: null, details: {}, ...over });
const viewer = { eligible: true, problem: null, votedFor: [] as string[], votesCast: 0, remaining: 1 };
const data = (over: Partial<CampaignData> = {}): CampaignData => ({
  campaign: {
    id: 'v', slug: 'sample', title: 'Sample awards', summary: null, description: 'About it', rules: 'Be fair', coverImage: null, organiserName: 'Sample Organiser', category: 'Music', country: null,
    opensAt: '2026-12-01T09:00:00Z', closesAt: '2027-01-20T09:00:00Z', phase: 'OPEN', voteRule: 'ONE_PER_ACCOUNT', allowance: 1, allowanceDaily: false, ruleText: 'One vote per account.', eligibility: ['Members'], resultsVisibility: 'LIVE', disclaimer: 'Counted by the server.',
  },
  candidates: [person('c1'), person('c2'), person('c3')],
  results: { state: 'PROVISIONAL', counts: { c1: 2, c2: 9, c3: 2 }, total: 13 },
  viewer,
  ...over,
});
let client: QueryClient;
const show = async (d: CampaignData) => {
  mockGet.mockResolvedValue(d);
  await render(<QueryClientProvider client={client}><CampaignScreen slug="sample" /></QueryClientProvider>);
  await screen.findByTestId('voting-campaign');
};
const rows = () => screen.getAllByTestId('voting-candidate').map((r) => r.props.accessibilityLabel as string);

beforeAll(() => initI18n('en'));
beforeEach(() => {
  mockStatus = 'signedIn';
  mockGet.mockReset();
  mockPost.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => client.clear());

test('places come from published totals; equal votes share a place', () => {
  const d = data();
  const s = standing(d.candidates, d.results)!;
  expect(s.order.map((c) => c.id)).toEqual(['c2', 'c1', 'c3']);
  expect([...s.place.values()]).toEqual([1, 2, 2]);
  expect(standing(d.candidates, { state: 'HIDDEN', reason: 'x' })).toBeNull();
  expect(standing(d.candidates, { state: 'PROVISIONAL', counts: {}, total: 0 })).toBeNull();
});

test('ranked first to last, and a search keeps the real place', async () => {
  await show(data());
  expect(rows()[0]).toContain('Place 1, Candidate c2');
  await fireEvent.press(screen.getByTestId('voting-search-toggle'));
  await fireEvent.changeText(screen.getByTestId('voting-candidate-search'), 'c3');
  expect(rows()).toEqual([expect.stringContaining('Place 2, Candidate c3')]);
});

test('hidden results show no places, votes or bars, and say why', async () => {
  await show(data({ results: { state: 'HIDDEN', reason: 'Shown when voting closes.' } }));
  expect(screen.getByText('Shown when voting closes.')).toBeTruthy();
  expect(rows()).toEqual(['Candidate c1, No. 1', 'Candidate c2, No. 2', 'Candidate c3, No. 3']);
  expect(screen.queryAllByTestId('voting-row-bar', { includeHiddenElements: true })).toHaveLength(0);
});

test('choose, confirm, and only the server\'s answer brings the tick', async () => {
  await show(data());
  expect(screen.getByText(en.voting.chooseOne)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('voting-cast'));
  expect(screen.queryByTestId('voting-confirm')).toBeNull();
  await fireEvent.press(screen.getAllByTestId('voting-candidate')[0]!);
  expect(screen.getByText('Vote for Candidate c2')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('voting-cast'));
  expect(mockPost).not.toHaveBeenCalled();
  expect(screen.queryByTestId('voting-mine')).toBeNull();
  const voted = { ...viewer, votedFor: ['c2'], votesCast: 1, remaining: 0 };
  mockPost.mockResolvedValue({ ok: true, voteId: 'x', candidate: { id: 'c2', name: 'Candidate c2', number: '2' }, at: '2026-12-31T09:00:00Z', message: '', viewer: voted });
  mockGet.mockResolvedValue(data({ viewer: voted }));
  await fireEvent.press(screen.getByTestId('voting-confirm'));
  await waitFor(() => expect(screen.getByTestId('voting-done')).toBeTruthy());
  expect(mockPost).toHaveBeenCalledWith('/voting/sample/vote', { candidateId: 'c2' });
  expect(screen.getAllByTestId('voting-mine')).toHaveLength(1);
  expect(screen.getByText(en.voting.shareCampaign)).toBeTruthy();
});

test('a refused vote stays in the sheet with the reason, and nothing turns green', async () => {
  await show(data());
  await fireEvent.press(screen.getAllByTestId('voting-candidate')[0]!);
  await fireEvent.press(screen.getByTestId('voting-cast'));
  mockPost.mockRejectedValue(new ApiError(409, 'CONFLICT', 'You have already voted in this campaign.'));
  await fireEvent.press(screen.getByTestId('voting-confirm'));
  expect(await screen.findByTestId('voting-error')).toBeTruthy();
  expect(screen.queryByTestId('voting-mine')).toBeNull();
  expect(screen.queryByTestId('voting-done')).toBeNull();
});

test('someone who has voted cannot choose again; a row opens the profile', async () => {
  await show(data({ viewer: { ...viewer, votedFor: ['c1'], votesCast: 1, remaining: 0 } }));
  expect(screen.getByTestId('voting-stopped')).toBeTruthy();
  expect(screen.queryByTestId('voting-cast')).toBeNull();
  await fireEvent.press(screen.getAllByTestId('voting-candidate')[0]!);
  expect(screen.getByTestId('voting-blocked')).toBeTruthy();
});

test('signed out, the bar offers sign in and nothing can be chosen', async () => {
  mockStatus = 'signedOut';
  await show(data({ viewer: null }));
  expect(screen.getByText(en.voting.signInButton)).toBeTruthy();
  expect(screen.getAllByTestId('voting-candidate')[0]!.props.accessibilityRole).toBe('button');
});
