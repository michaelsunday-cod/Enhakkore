/* Votes made by members in the app: choosing, sending, changing, signing in first, making one, and managing it. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@enhakkore/api-client';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { initI18n } from '@/core/i18n';
import en from '@/core/i18n/locales/en.json';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { CampaignScreen } from '@/features/voting/CampaignScreen';
import { VoteMakerScreen } from '@/features/voting/VoteMakerScreen';
import { ManageVoteScreen, YourVotesScreen } from '@/features/voting/YourVotesScreens';
import type { CampaignData, Candidate } from '@/features/voting/data';
import { forgetVote, keepVote, keptVote, takeVotePath } from '@/features/voting/pendingVote';
import { ConfirmProvider } from '@/ui';

const mockApi = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockStatus = 'signedIn';
let mockParams: Record<string, string> = {};
jest.mock('@/core/api', () => ({ client: Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((m) => [m, (...a: unknown[]) => (mockApi as Record<string, jest.Mock>)[m]!(...a)])) }));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: mockStatus, user: null }) }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
  return { router, useRouter: () => router, useLocalSearchParams: () => mockParams };
});

const m = en.memberVote;
const person = (id: string, category: string | null, over: Partial<Candidate> = {}): Candidate => ({ id, number: id.slice(1), name: `Name ${id}`, photo: null, bio: null, category, details: {}, username: null, ...over });
const viewer = { eligible: true, problem: null, votedFor: [] as string[], votesCast: 0, remaining: null, isCreator: false, cancelled: [] };
const two = [person('c1', 'Chair'), person('c2', 'Chair'), person('c3', 'Secretary')];
const question = [person('q1', null), person('q2', null)];
const data = (over: Partial<CampaignData> = {}, campaign: Partial<CampaignData['campaign']> = {}): CampaignData => ({
  campaign: {
    id: 'v', slug: 'sample', title: 'Club leaders', summary: null, description: 'About it', rules: 'One vote for each role.', coverImage: null, organiserName: 'Sample', category: null as never, country: null,
    opensAt: '2026-12-01T09:00:00Z', closesAt: '2030-01-20T09:00:00Z', phase: 'OPEN', voteRule: 'ONE_PER_CATEGORY', allowance: 1, allowanceDaily: false, ruleText: '', eligibility: [], resultsVisibility: 'HIDDEN_UNTIL_CLOSE', disclaimer: 'Made by a member.',
    byMember: true, kind: 'LEADERSHIP', cancelled: false, privacyNote: 'The creator sees totals.', ...campaign,
  },
  candidates: two, results: { state: 'HIDDEN', reason: '' }, viewer, ...over,
} as CampaignData);

let client: QueryClient;
const wrap = (ui: ReactElement) => <QueryClientProvider client={client}><ConfirmProvider>{ui}</ConfirmProvider></QueryClientProvider>;
const show = async (d: CampaignData) => {
  mockApi.get.mockResolvedValue(d);
  const view = await render(wrap(<CampaignScreen slug="sample" />));
  await screen.findByTestId('member-vote');
  return view;
};
const press = (id: string, at = 0) => fireEvent.press(screen.getAllByTestId(id)[at]!);

beforeAll(() => initI18n('en'));
beforeEach(() => {
  mockStatus = 'signedIn';
  mockParams = {};
  Object.values(mockApi).forEach((f) => f.mockReset());
  Object.values(router).forEach((f) => (f as jest.Mock).mockClear?.());
  setStoreForTests(memoryStore());
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => client.clear());

test('one role at a time, a check, then every choice is sent together', async () => {
  mockApi.put.mockResolvedValue({ choices: ['c2', 'c3'] });
  await show(data());
  expect(screen.getByText('Role 1 of 2')).toBeTruthy();
  expect(screen.queryByText('Name c3')).toBeNull();
  expect(screen.getByTestId('vote-next').props.accessibilityState.disabled).toBe(true);
  await press('vote-option', 1);
  await press('vote-next');
  await press('vote-option');
  await press('vote-next');
  expect(screen.getByTestId('vote-check')).toBeTruthy();
  expect(mockApi.put).not.toHaveBeenCalled();
  mockApi.get.mockResolvedValue(data({ viewer: { ...viewer, votedFor: ['c2', 'c3'] } }));
  await press('vote-send');
  await screen.findByTestId('vote-done');
  expect(mockApi.put).toHaveBeenCalledWith('/voting/sample/ballot', { choices: ['c2', 'c3'] });
});

test('a role can be skipped, and the check says so', async () => {
  await show(data());
  await press('vote-skip');
  await press('vote-option');
  await press('vote-next');
  expect(screen.getByText(m.noVote)).toBeTruthy();
});

test('a refused vote keeps the choices, says why, and shows no tick', async () => {
  mockApi.put.mockRejectedValue(new ApiError(409, 'closed_vote', 'Voting has closed.'));
  await show(data({ candidates: question }, { kind: 'QUESTION' }));
  await press('vote-option');
  await press('vote-send');
  expect(await screen.findByText('Voting has closed.')).toBeTruthy();
  expect(screen.queryByTestId('vote-done')).toBeNull();
  expect(screen.getAllByTestId('vote-option')[0]!.props.accessibilityState.checked).toBe(true);
});

test('a vote can be changed until it closes', async () => {
  mockApi.put.mockResolvedValue({ choices: ['q2'] });
  await show(data({ candidates: question, viewer: { ...viewer, votedFor: ['q1'] } }, { kind: 'QUESTION' }));
  expect(screen.queryAllByTestId('vote-option')).toHaveLength(0);
  await press('vote-change');
  await press('vote-option', 1);
  await press('vote-send');
  await waitFor(() => expect(mockApi.put).toHaveBeenCalledWith('/voting/sample/ballot', { choices: ['q2'] }));
});

test('signed out: choices are kept, nothing is sent, and signing in leads back to them', async () => {
  mockStatus = 'signedOut';
  const view = await show(data({ candidates: question, viewer: null }, { kind: 'QUESTION' }));
  await press('vote-option', 1);
  await press('vote-sign-up');
  expect(router.replace).toHaveBeenCalledWith('/(auth)');
  expect(router.push).toHaveBeenCalledWith('/(auth)/sign-up');
  expect(mockApi.put).not.toHaveBeenCalled();
  expect(takeVotePath()).toBe('/voting/sample');
  expect(takeVotePath()).toBeNull();
  await view.unmount();
  client.clear();
  mockStatus = 'signedIn';
  await show(data({ candidates: question }, { kind: 'QUESTION' }));
  expect(screen.getAllByTestId('vote-option')[1]!.props.accessibilityState.checked).toBe(true);
  expect(screen.getByText(m.notSent)).toBeTruthy();
  expect(mockApi.put).not.toHaveBeenCalled();
});

test('kept choices last a day, belong to one vote, and a damaged copy is forgotten', () => {
  keepVote('sample', { '': 'q1' }, 1_000);
  expect(keptVote('other', 2_000)).toBeNull();
  expect(keptVote('sample', 2_000)).toEqual({ '': 'q1' });
  expect(keptVote('sample', 1_000 + 24 * 3_600_000)).toBeNull();
  keepVote('../admin', {});
  expect(takeVotePath()).toBeNull();
  keepVote('sample', {});
  forgetVote();
  expect(takeVotePath()).toBeNull();
});

test('a profile opens only when the server gives one, and a name can be reported', async () => {
  mockApi.post.mockResolvedValue({});
  await show(data({ candidates: [person('c1', 'Chair', { username: 'asha' }), person('c2', 'Chair')] }));
  await press('vote-about');
  expect(screen.getByTestId('vote-profile')).toBeTruthy();
  await press('vote-about', 1);
  expect(screen.queryByTestId('vote-profile')).toBeNull();
  await press('vote-report-name');
  await press('vote-reason-0');
  await press('vote-report-send');
  await screen.findByTestId('vote-report-sent');
  expect(mockApi.post).toHaveBeenCalledWith('/community/reports', { targetType: 'VOTE_CANDIDATE', targetId: 'c2', reason: 'This is about me and I do not agree', details: '' });
});

test('a tie has no winner; hidden results are never drawn', async () => {
  const view = await show(data({ candidates: question, results: { state: 'FINAL', counts: { q1: 2, q2: 2 }, total: 4 } }, { kind: 'QUESTION', phase: 'CLOSED' }));
  expect(screen.getByText(new RegExp(m.tie))).toBeTruthy();
  expect(screen.queryByText(m.won.QUESTION)).toBeNull();
  await view.unmount();
  client.clear();
  await show(data());
  expect(screen.queryByTestId('vote-results')).toBeNull();
});

test('making a question: each step is saved, and it is public only after Publish', async () => {
  const made = { id: 'n1', slug: 'hike', title: 'Where next?', kind: 'QUESTION', status: 'DRAFT', phase: null, coverImage: null, opensAt: '2026-12-01T09:00:00Z', closesAt: '2030-01-20T09:00:00Z', results: 'LIVE' };
  mockApi.post.mockImplementation((path: string) => Promise.resolve(path.endsWith('/publish') ? { ...made, status: 'PUBLISHED', phase: 'OPEN' } : made));
  mockApi.put.mockResolvedValue({});
  mockApi.patch.mockResolvedValue({});
  await render(wrap(<VoteMakerScreen />));
  await press('vote-kind-QUESTION');
  await press('vote-continue');
  expect(mockApi.post).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByTestId('vote-title'), 'Where next?');
  await press('vote-continue');
  await screen.findByTestId('vote-step-2');
  for (const name of ['Hills', 'Coast']) {
    await press('vote-add');
    await fireEvent.changeText(screen.getByTestId('vote-add-name'), name);
    await press('vote-add-save');
  }
  await press('vote-continue');
  await screen.findByTestId('vote-step-3');
  await press('vote-results-LIVE');
  await press('vote-continue');
  await screen.findByTestId('vote-step-4');
  expect(mockApi.post).toHaveBeenCalledTimes(1);
  expect(mockApi.put).toHaveBeenCalledWith('/voting/mine/n1/options', { groups: [{ name: '', options: [{ name: 'Hills', about: '', username: null }, { name: 'Coast', about: '', username: null }] }] });
  expect(mockApi.patch).toHaveBeenCalledWith('/voting/mine/n1', { results: 'LIVE' });
  await press('vote-continue');
  await screen.findByTestId('vote-ready');
  expect(mockApi.post).toHaveBeenLastCalledWith('/voting/mine/n1/publish');
});

const mineVote = { id: 'n1', slug: 'hike', title: 'Where next?', kind: 'QUESTION', status: 'PUBLISHED', phase: 'OPEN', coverImage: null, opensAt: '2026-12-01T09:00:00Z', closesAt: '2030-01-20T09:00:00Z', results: 'HIDDEN_UNTIL_CLOSE', about: '', locked: true, groups: [{ name: '', options: [{ id: 'q1', name: 'Hills', about: '', username: null }, { id: 'q2', name: 'Coast', about: '', username: null }] }] };

test('managing: private totals, and cancelling asks first', async () => {
  mockApi.get.mockImplementation((path: string) => Promise.resolve(path.endsWith('/results') ? { counts: { q1: 1 }, voters: 1, final: false } : mineVote));
  mockApi.post.mockResolvedValue({});
  await render(wrap(<ManageVoteScreen id="n1" />));
  expect(await screen.findByText(/Only you and our safety team can see this/)).toBeTruthy();
  await press('manage-cancel');
  expect(mockApi.post).not.toHaveBeenCalled();
  expect(await screen.findByText(m.cancelTitle)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getAllByText(m.cancelVote).at(-1)!); });
  await waitFor(() => expect(mockApi.post).toHaveBeenCalledWith('/voting/mine/n1/cancel'));
});

test('your votes: a draft goes on, a vote opens to manage', async () => {
  mockApi.get.mockResolvedValue({ items: [{ ...mineVote, id: 'd1', status: 'DRAFT', phase: null }, mineVote] });
  await render(wrap(<YourVotesScreen />));
  await screen.findAllByTestId('your-vote');
  await press('your-vote');
  await press('your-vote', 1);
  expect((router.push as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['/voting/new?id=d1', '/voting/mine/n1']);
});
