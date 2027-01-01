/* Recaps as reels: the cards in Explore's first tab, and the full screen they open. */
import type { Recap } from '@enhakkore/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initI18n } from '@/core/i18n';
import { RecapFeed } from '@/features/recaps/RecapFeed';
import { RecapReel } from '@/features/recaps/RecapReel';
import { WatchScreen } from '@/features/recaps/WatchScreen';
import { growFrom, setFeed } from '@/features/recaps/reels';

const mockList = jest.fn();
const mockReact = jest.fn();
const mockComments = jest.fn();
const mockComment = jest.fn();
const mockRemoveComment = jest.fn();
jest.mock('@/core/api', () => ({ api: { recaps: { list: (...a: unknown[]) => mockList(...a), react: (...a: unknown[]) => mockReact(...a), remove: jest.fn(), restore: jest.fn(), comments: (...a: unknown[]) => mockComments(...a), comment: (...a: unknown[]) => mockComment(...a), removeComment: (...a: unknown[]) => mockRemoveComment(...a) }, report: jest.fn() } }));
jest.mock('@/ui/motion', () => ({ ...jest.requireActual('@/ui/motion'), useReducedMotion: () => true }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useIsFocused: () => true, useLocalSearchParams: () => ({ id: 'r2' }), useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
const { router } = jest.requireMock('expo-router');

const recap = (id: string, over: Partial<Recap> = {}): Recap => ({
  id, caption: `Caption ${id}`, media: [{ url: `https://x.test/${id}.jpg`, kind: 'IMAGE' }] as Recap['media'], createdAt: new Date().toISOString(), status: 'PUBLISHED', attended: false,
  author: { name: 'Sample Runner', username: 'runner', avatarUrl: null },
  activity: { id: `a-${id}`, slug: `run-${id}`, title: `Run ${id}`, startsAt: null, coverImage: null, href: `/activities/run-${id}` },
  community: null, reactions: { '❤️': 2 }, mine: [], comments: 4, canDelete: false, ...over,
});
let client: QueryClient;
const show = (ui: ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 800 }, insets: { top: 40, bottom: 20, left: 0, right: 0 } }}>
      <GestureHandlerRootView><QueryClientProvider client={client}>{ui}</QueryClientProvider></GestureHandlerRootView>
    </SafeAreaProvider>,
  );

beforeAll(() => initI18n('en'));
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  mockList.mockReset().mockResolvedValue({ items: [recap('r1'), recap('r2'), recap('r3')], hasMore: false, next: null });
  mockReact.mockReset().mockResolvedValue({ reactions: { '❤️': 3 }, mine: ['❤️'] });
  for (const f of ['push', 'back', 'replace']) router[f].mockClear();
});
afterEach(() => client.clear());

test('a tap on a card opens that recap in full screen', async () => {
  await show(<RecapFeed />);
  await fireEvent.press((await screen.findAllByTestId('reel-open'))[1]);
  // Tests have no screen to measure the card on: it opens all the same.
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/recaps/watch', params: { id: 'r2' } }));
});

test('a heart counts at once and the saved list agrees; holding it offers all five', async () => {
  await show(<RecapFeed />);
  await fireEvent.press((await screen.findAllByTestId('reel-heart'))[0]);
  await waitFor(() => expect(mockReact).toHaveBeenCalledWith('r1', '❤️', 'run-r1'));
  await waitFor(() => expect(screen.getAllByTestId('reel-heart')[0].props.accessibilityLabel).toMatch(/3$/));
  // Red on a recap; the saved hearts elsewhere stay pink.
  expect(JSON.stringify(screen.getAllByTestId('reel-heart')[0].toJSON?.() ?? screen.toJSON())).toContain('#FF3040');
  const saved = client.getQueriesData<{ pages: { items: Recap[] }[] }>({ queryKey: ['recaps'] })[0][1]!;
  expect(saved.pages[0].items[0].mine).toEqual(['❤️']);
  await fireEvent(screen.getAllByTestId('reel-heart')[0], 'longPress');
  expect(screen.getByTestId('reel-reactions').children).toHaveLength(5);
});

test('the activity and the author open their own pages', async () => {
  await show(<RecapReel recap={recap('r1')} width={360} height={560} />);
  await fireEvent.press(screen.getByTestId('recap-activity'));
  expect(router.push).toHaveBeenLastCalledWith('/activities/run-r1');
});

test('several parts have a mark each, and say which one is open', async () => {
  const media = [1, 2, 3].map((n) => ({ url: `https://x.test/p${n}.jpg`, kind: 'IMAGE' })) as Recap['media'];
  await show(<RecapReel recap={recap('r1', { media })} width={360} height={560} />);
  expect(screen.getByLabelText('Part 1 of 3')).toBeTruthy();
  expect(screen.getByTestId('reel-marks').children).toHaveLength(3);
});

test('no recaps yet is said plainly', async () => {
  mockList.mockResolvedValue({ items: [], hasMore: false, next: null });
  await show(<RecapFeed />);
  expect(await screen.findByTestId('recaps-empty')).toBeTruthy();
});

test('the username is plain and bold with the name under it; without one, just the name', async () => {
  const view = await show(<RecapReel recap={recap('r1')} width={360} height={560} />);
  expect(screen.getByText('runner')).toBeTruthy();
  expect(screen.getByTestId('reel-name').props.children).toBe('Sample Runner');
  expect(screen.queryByText(/@/)).toBeNull();
  await view.unmount();
  await show(<RecapReel recap={recap('r1', { author: { name: 'Sample Runner', username: null, avatarUrl: null } })} width={360} height={560} />);
  expect(screen.getAllByText('Sample Runner')).toHaveLength(1);
});

test('one recap on its own fills the page; with more, the next one shows below', async () => {
  const heights = async () => {
    await show(<RecapFeed />);
    await fireEvent(screen.getByTestId('recap-feed'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 900 } } });
    return StyleSheet.flatten((await screen.findAllByTestId('recap-reel'))[0].props.style).height as number;
  };
  const many = await heights();
  await screen.unmount();
  client.clear();
  mockList.mockResolvedValue({ items: [recap('r1')], hasMore: false, next: null });
  expect(await heights()).toBeGreaterThan(many);
});

describe('full screen', () => {
  const open = async () => {
    await show(<WatchScreen />);
    await fireEvent(screen.getByTestId('recap-watch'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } } });
    await screen.findByTestId('watch-list');
  };

  test('says what comes next, and the feed underneath keeps up', async () => {
    const showCard = jest.fn();
    const undo = setFeed({ show: showCard, place: async () => null });
    await open();
    await waitFor(() => expect(screen.getAllByTestId('watch-next', { includeHiddenElements: true }).length).toBeGreaterThan(0));
    await fireEvent.scroll(screen.getByTestId('watch-list'), { nativeEvent: { contentOffset: { x: 0, y: 1600 }, contentSize: { width: 390, height: 2400 }, layoutMeasurement: { width: 390, height: 800 } } });
    expect(showCard).toHaveBeenLastCalledWith('r3');
    undo();
  });

  test('the arrow and Android Back both close it', async () => {
    growFrom(null);
    const handlers: (() => boolean | null | undefined)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, fn) => { handlers.push(fn as never); return { remove: () => undefined }; });
    await open();
    await fireEvent.press(screen.getByTestId('watch-close'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(handlers.length).toBeGreaterThan(0);
    expect(handlers.at(-1)!()).toBe(true);
  });
});

const said = (id: string, body: string, over = {}) => ({ id, body, createdAt: new Date().toISOString(), author: { name: 'Sample Runner', username: 'runner', avatarUrl: null }, canDelete: false, canReport: false, ...over });

test('comments open over the recap: read, write and remove there, and the recap stays where it was', async () => {
  mockComments.mockReset().mockResolvedValue([said('c1', 'Good run'), said('c2', 'Mine', { canDelete: true })]);
  mockComment.mockReset().mockResolvedValue(said('c3', 'See you Friday', { canDelete: true }));
  mockRemoveComment.mockReset().mockResolvedValue({ ok: true });
  await show(<RecapReel recap={recap('r1')} width={360} height={560} />);
  expect(mockComments).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('recap-comments'));
  await screen.findByText(/Good run/);
  expect(router.push).not.toHaveBeenCalled();
  expect(screen.getByText('2 comments')).toBeTruthy();
  expect(mockComments).toHaveBeenCalledWith('r1', 'run-r1');

  await fireEvent.changeText(screen.getByTestId('recap-comment-input'), 'See you Friday');
  await fireEvent.press(screen.getByTestId('recap-comment-send'));
  await screen.findByText(/See you Friday/);
  expect(mockComment).toHaveBeenCalledWith('r1', 'See you Friday', 'run-r1');
  expect(screen.getByTestId('recap-comment-input').props.value).toBe('');

  // The question is in the row itself: an iPhone cannot show a second window over this one.
  await fireEvent.press(screen.getAllByTestId('recap-comment-remove')[0]);
  expect(mockRemoveComment).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('recap-comment-keep'));
  await fireEvent.press(screen.getAllByTestId('recap-comment-remove')[0]);
  await fireEvent.press(screen.getByTestId('recap-comment-remove-yes'));
  await waitFor(() => expect(screen.queryByText(/Mine/)).toBeNull());
  expect(mockRemoveComment).toHaveBeenCalledWith('r1', 'c2');
});

test('the comments close before a profile or a report opens', async () => {
  mockComments.mockReset().mockResolvedValue([said('c1', 'Good run', { canReport: true })]);
  await show(<RecapReel recap={recap('r1')} width={360} height={560} />);
  await fireEvent.press(screen.getByTestId('recap-comments'));
  await fireEvent.press(await screen.findByTestId('recap-comment-report'));
  await screen.findByTestId('report-send', {}, { timeout: 3000 });
  await waitFor(() => expect(screen.queryByTestId('recap-comments-sheet')).toBeNull());
});
