/* The inbox and a conversation as they look and work: rows, pills, bubbles, the held-message menu, replies and the person sheet. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Alert, StyleSheet } from 'react-native';
import { initI18n } from '@/core/i18n';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { canOpenMember } from '@/features/chats/ChatSheet';
import { dayLabel, placeOf } from '@/features/chats/format';
import { InboxScreen } from '@/features/chats/InboxScreen';
import { previewKindOf } from '@/features/chats/inbox';
import { ThreadScreen } from '@/features/chats/ThreadScreen';
import { buildTheme, ConfirmProvider, ThemeProvider } from '@/ui';

const mockPush = jest.fn();
jest.mock('expo-router', () => { const { useEffect } = jest.requireActual('react'); const router = { push: (...a: unknown[]) => mockPush(...a), navigate: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }; return { router, useRouter: () => router, useFocusEffect: (run: () => void) => useEffect(run, [run]) }; });
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ status: 'signedIn', user: { id: 'me' } }) }));
jest.mock('@/core/realtime', () => ({ watchInbox: () => () => undefined, watchConversation: () => () => undefined }));
jest.mock('@/core/storage/chatDb', () => ({ loadThread: async () => null, saveThread: async () => undefined, loadOlderLocal: async () => ({ messages: [], more: false }) }));
jest.mock('@/features/account/PushPrompt', () => ({ PushPrompt: () => null }));
const mockChats = { direct: jest.fn(), groups: jest.fn(), tripGroups: jest.fn(async () => ({ items: [] as object[] })), directThread: jest.fn(), group: jest.fn(), groupHistory: jest.fn(), sendDirect: jest.fn(), sendGroup: jest.fn(), markRead: jest.fn(async () => ({})), respond: jest.fn(async () => ({})), block: jest.fn(async () => ({})), reportDirect: jest.fn(), reportGroup: jest.fn(), openGroup: jest.fn() };
jest.mock('@/core/api', () => ({ get api() { return { chats: mockChats }; } }));

const mockPick = jest.fn();
const mockUpload = jest.fn();
const mockPrepare = jest.fn();
jest.mock('@/features/chats/pickPhoto', () => ({ pickPhoto: (...a: unknown[]) => mockPick(...a), preparePhoto: (...a: unknown[]) => mockPrepare(...a) }));
jest.mock('@/core/upload', () => ({ uploadFile: (...a: unknown[]) => mockUpload(...a) }));

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/v1/enhakkore/chat-media/abc.jpg';
const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 9, minute)).toISOString();
const person = { id: 'u2', name: 'Test Person', username: 'tester', avatarUrl: null, available: true };
const line = (id: string, minute: number, over: object = {}) => ({ id, authorId: 'u2', mine: false, kind: 'TEXT', body: `words ${id}`, attachments: [], createdAt: at(minute), removed: false, replyTo: null, reactions: [], ...over });
const summary = (id: string, over: object = {}) => ({ id, member: person, requestStatus: 'ACCEPTED', incomingRequest: false, waitingForThem: false, muted: false, archived: false, unread: 0, lastMessage: { mine: false, preview: 'Hello', createdAt: at(1) }, updatedAt: at(1), ...over });
const groupRow = (over: object = {}) => ({ id: 'g1', subjectType: 'ACTIVITY', subjectId: 'a1', category: 'ACTIVITY', section: null, gaming: false, image: null, archived: false, title: 'Morning walk', href: '/activities/walk', unreadCount: 2, lastMessage: { body: 'IMG_1.jpg', kind: 'IMAGE', createdAt: at(2), author: { id: 'u3', name: 'ana' } }, lastAuthor: '@ana', startsAt: '2026-12-22T07:00:00Z', lifecycle: 'UPCOMING', ...over });
const thread = (items: object[], over: object = {}) => ({ id: 'd1', member: person, requestStatus: 'ACCEPTED', incomingRequest: false, canSend: true, muted: false, blocked: false, otherReadAt: at(3), items, hasMore: false, ...over });

let client: QueryClient;
const show = async (ui: React.ReactElement, mode: 'light' | 'dark' = 'light') => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={client}><ThemeProvider fixed={{ id: 'monochrome', mode }}><ConfirmProvider>{ui}</ConfirmProvider></ThemeProvider></QueryClientProvider>);
};

beforeAll(() => initI18n('en'));
beforeEach(() => {
  setStoreForTests(memoryStore());
  jest.clearAllMocks();
  mockPrepare.mockImplementation(async (asset: { uri: string }) => asset.uri);
  mockChats.direct.mockImplementation(async (box: string) => ({ items: box === 'requests' ? [summary('r1', { requestStatus: 'PENDING', incomingRequest: true })] : [summary('d1', { unread: 3, lastMessage: { mine: false, preview: '[voice]', createdAt: at(5) } })], counts: { requests: 1, unread: 3 } }));
  mockChats.groups.mockResolvedValue({ items: [groupRow()] });
});
afterEach(() => { client.clear(); setStoreForTests(null); });

describe('the inbox', () => {
  it('has the logo, search, new chat and account, and three filters without All, with a dot where something is unread', async () => {
    await show(<InboxScreen />);
    await screen.findByTestId('chat-row-d-d1');
    expect(within(screen.getByTestId('chats-top-bar')).getByRole('header', { name: 'Chats' })).toBeTruthy();
    expect(screen.queryByText('Chats')).toBeNull();
    for (const id of ['chats-search', 'chats-new', 'account-button']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getAllByRole('tab').map((x) => x.props.testID)).toEqual(['chats-tab-personal', 'chats-tab-groups', 'chats-tab-activities']);
    expect(screen.getByTestId('chats-tab-personal')).toBeSelected();
    expect(screen.getByTestId('chats-tab-personal-dot')).toBeTruthy();
    expect(screen.getByTestId('chats-tab-personal')).toHaveProp('accessibilityLabel', 'People, 1 unread');
    expect(screen.queryByTestId('chats-tab-groups-dot')).toBeNull();
  });

  it('shows a voice message as an icon and words, with what is unread', async () => {
    await show(<InboxScreen />);
    const row = await screen.findByTestId('chat-row-d-d1');
    expect(within(row).getByText('Voice message')).toBeTruthy();
    expect(within(row).getByTestId('chat-row-icon-voice', { includeHiddenElements: true })).toBeTruthy();
    expect(within(row).getByText('3')).toBeTruthy();
    expect(screen.queryByText('[voice]')).toBeNull();
  });

  it('an activity row keeps its kind, date and state, and names people without "@"', async () => {
    await show(<InboxScreen />);
    await fireEvent.press(screen.getByTestId('chats-tab-activities'));
    const row = await screen.findByTestId('chat-row-g-ACTIVITY-a1');
    expect(within(row).getByText('ana:')).toBeTruthy();
    expect(within(row).getByText('Photo')).toBeTruthy();
    expect(within(row).getByText(/Activity · .*22.* · Upcoming/)).toBeTruthy();
  });

  it('new chat offers friends, people near you, a group and Nia', async () => {
    await show(<InboxScreen />);
    for (const [key, path] of [['friend', '/account/friends'], ['nearby', '/nearby'], ['group', '/study-groups/new'], ['nia', '/nia']]) {
      await fireEvent.press(screen.getByTestId('chats-new'));
      await fireEvent.press(await screen.findByTestId(`chats-new-sheet-${key}`));
      expect(mockPush).toHaveBeenLastCalledWith(path);
    }
  });

  it('opens on people only, a dot shows what is unread elsewhere, and unread is blue', async () => {
    await show(<InboxScreen />);
    await screen.findByTestId('chat-row-d-d1');
    expect(await screen.findByTestId('chats-tab-activities-dot')).toBeTruthy();
    expect(screen.queryByTestId('chat-row-g-ACTIVITY-a1')).toBeNull();
    const c = buildTheme('monochrome', 'light').colors;
    expect(StyleSheet.flatten(within(screen.getByTestId('chat-row-d-d1')).getByText('3').props.style).color).toBe(c.onLink);
    expect(StyleSheet.flatten(screen.getByTestId('chats-tab-personal-dot').props.style).backgroundColor).toBe(c.link);
  });

  it('searching looks through every chat, and choosing a filter goes back to it', async () => {
    await show(<InboxScreen />);
    await screen.findByTestId('chats-tab-activities-dot');
    await fireEvent.changeText(screen.getByTestId('chats-search'), 'morning');
    expect(screen.getByTestId('chat-row-g-ACTIVITY-a1')).toBeTruthy();
    expect(screen.queryByTestId('chat-row-d-d1')).toBeNull();
    expect(screen.getByTestId('chats-tab-personal')).not.toBeSelected();
    await fireEvent.press(screen.getByTestId('chats-tab-personal'));
    expect(screen.getByTestId('chats-search')).toHaveProp('value', '');
    expect(screen.getByTestId('chat-row-d-d1')).toBeTruthy();
  });

  it('requests are one line, only while there are any; Decline is red', async () => {
    await show(<InboxScreen />);
    expect(await screen.findByTestId('chats-requests-line')).toHaveProp('accessibilityLabel', '1 message request');
    expect(screen.queryByText('Accept')).toBeNull();
    // They are from people, so they are not shown over communities or trips.
    await fireEvent.press(screen.getByTestId('chats-tab-groups'));
    expect(screen.queryByTestId('chats-requests-line')).toBeNull();
    await fireEvent.press(screen.getByTestId('chats-tab-personal'));
    await fireEvent.press(screen.getByTestId('chats-requests-line'));
    expect(StyleSheet.flatten((await screen.findByText('Decline')).props.style).color).toBe(buildTheme('monochrome', 'light').colors.danger);
    await fireEvent.press(screen.getByTestId('chats-requests-back'));
    expect(await screen.findByTestId('chat-row-d-d1')).toBeTruthy();
    client.clear();
    await screen.unmount();
    const before = mockChats.direct.getMockImplementation()!;
    mockChats.direct.mockImplementation(async (box: string) => (box === 'requests' ? { items: [] } : before(box)));
    await show(<InboxScreen />);
    await screen.findByTestId('chat-row-d-d1');
    expect(screen.queryByTestId('chats-requests-line')).toBeNull();
  });

  it('a link to the requests opens them', async () => {
    await show(<InboxScreen open="requests" />);
    expect(await screen.findByTestId('chats-requests')).toBeTruthy();
    expect(await screen.findByText('Accept')).toBeTruthy();
  });

  it('chats that could not load are never called "none yet"', async () => {
    mockChats.groups.mockRejectedValue(new Error('down'));
    await show(<InboxScreen />);
    await screen.findByTestId('chat-row-d-d1');
    await fireEvent.changeText(screen.getByTestId('chats-search'), 'person');
    expect(await screen.findByTestId('chats-some-missing')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chats-tab-groups'));
    expect(await screen.findByTestId('chats-error')).toBeTruthy();
    expect(screen.queryByTestId('chats-empty')).toBeNull();
  });

  it('a request can be accepted from the list', async () => {
    await show(<InboxScreen />);
    await fireEvent.press(await screen.findByTestId('chats-requests-line'));
    await fireEvent.press(await screen.findByText('Accept'));
    await waitFor(() => expect(mockChats.respond).toHaveBeenCalledWith('r1', true));
  });

  it('accepting waits for the server, and a refusal leaves the request to answer again', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let refuse: (e: Error) => void = () => undefined;
    mockChats.respond.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    await show(<InboxScreen open="requests" />);
    await fireEvent.press(await screen.findByText('Accept'));
    await waitFor(() => expect(mockChats.respond).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalled();
    await act(async () => refuse(new Error('down')));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByText('Accept'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/chats/direct/r1'));
    alert.mockRestore();
  });

  it('an empty tab says so with one thing to do; a search with no match can be cleared', async () => {
    await show(<InboxScreen />);
    await screen.findByTestId('chat-row-d-d1');
    await fireEvent.press(screen.getByTestId('chats-tab-groups'));
    expect(await screen.findByText('No group chats yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Find something to join'));
    expect(mockPush).toHaveBeenLastCalledWith('/');
    await fireEvent.press(screen.getByTestId('chats-tab-personal'));
    await fireEvent.changeText(screen.getByTestId('chats-search'), 'zzz');
    expect(screen.getByTestId('chats-no-match')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('chats-search-clear'));
    expect(screen.getByTestId('chat-row-d-d1')).toBeTruthy();
  });
});

describe('a private chat', () => {
  const items = [line('m1', 1), line('m2', 2, { authorId: 'me', mine: true }), line('m3', 4, { authorId: 'me', mine: true }), line('m4', 5, { kind: 'IMAGE', body: 'Photo', attachments: [PHOTO] })];
  const open = async (over: object = {}, mode: 'light' | 'dark' = 'light') => {
    mockChats.directThread.mockResolvedValue(thread(items, over));
    await show(<ThreadScreen kind="direct" id="d1" />, mode);
    await screen.findByText('words m1');
  };
  const hold = (id: string) => fireEvent(screen.getByTestId(`chat-message-${id}`), 'longPress');

  it('names the person without "@", and shows what was read and what was only sent', async () => {
    await open();
    expect(screen.getByText('tester')).toBeTruthy();
    expect(screen.queryByText(/@/)).toBeNull();
    expect(within(screen.getByTestId('chat-message-m2')).getByTestId('chat-read')).toBeTruthy();
    expect(within(screen.getByTestId('chat-message-m3')).getByTestId('chat-sent')).toBeTruthy();
  });

  it.each(['light', 'dark'] as const)('my words stand on the theme\'s solid bubble (%s)', async (mode) => {
    await open({}, mode);
    const c = buildTheme('monochrome', mode).colors;
    expect(StyleSheet.flatten(screen.getByText('words m2').props.style).color).toBe(c.onPrimary);
    expect(StyleSheet.flatten(screen.getByText('words m1').props.style).color).toBe(c.text);
  });

  it('holding my message offers Reply and Copy, never Report', async () => {
    await open();
    await hold('m2');
    const menu = await screen.findByTestId('message-menu');
    expect(within(menu).queryByTestId('chat-menu-report')).toBeNull();
    await fireEvent.press(screen.getByTestId('chat-menu-copy'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('words m2');
  });

  it('holding theirs can report it', async () => {
    await open();
    await hold('m1');
    await fireEvent.press(await screen.findByTestId('chat-menu-report'));
    expect(await screen.findByTestId('report-sheet')).toBeTruthy();
  });

  it('a reply quotes the message and is sent with its id; Send shows only when there are words', async () => {
    await open();
    mockChats.sendDirect.mockImplementation(async (_id: string, input: { body: string; clientId: string }) => ({ ...line('m9', 9, { authorId: 'me', mine: true, body: input.body }), clientId: input.clientId }));
    expect(screen.queryByTestId('chat-send')).toBeNull();
    await hold('m1');
    await fireEvent.press(await screen.findByTestId('chat-menu-reply'));
    expect(within(screen.getByTestId('chat-replying')).getByText('Replying to Test Person')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'On my way');
    await fireEvent.press(screen.getByTestId('chat-send'));
    await waitFor(() => expect(mockChats.sendDirect).toHaveBeenCalledWith('d1', expect.objectContaining({ body: 'On my way', replyToId: 'm1' })));
    expect(screen.queryByTestId('chat-replying')).toBeNull();
  });

  it('a chosen photo is shown first; only Send uploads it, with the words typed there', async () => {
    await open();
    mockPick.mockResolvedValue({ uri: 'file:///pick.heic', width: 400, height: 300 });
    mockUpload.mockRejectedValueOnce(new Error('No signal')).mockResolvedValue({ url: PHOTO });
    mockChats.sendDirect.mockImplementation(async (_id: string, input: { body: string; clientId: string }) => ({ ...line('m9', 9, { authorId: 'me', mine: true, body: input.body, kind: 'IMAGE', attachments: [PHOTO] }), clientId: input.clientId }));
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'Look');
    await fireEvent.press(screen.getByTestId('chat-photo'));
    expect(await screen.findByTestId('chat-photo-preview')).toBeTruthy();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(screen.getByTestId('chat-photo-caption')).toHaveProp('value', 'Look');
    await fireEvent.changeText(screen.getByTestId('chat-photo-caption'), 'Look at this');
    // It fails: the photo and the words are still there to try again.
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    expect(await screen.findByTestId('chat-photo-problem')).toBeTruthy();
    expect(screen.getByTestId('chat-photo-caption')).toHaveProp('value', 'Look at this');
    expect(mockChats.sendDirect).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    await waitFor(() => expect(mockChats.sendDirect).toHaveBeenCalledWith('d1', expect.objectContaining({ body: 'Look at this', attachments: [PHOTO] })));
    expect(screen.getByTestId('chat-input')).toHaveProp('value', '');
  });

  it('a chosen photo is made ready at once, without being uploaded; one that failed is made ready again on the next Send', async () => {
    mockChats.directThread.mockResolvedValue(thread([line('m1', 1)]));
    mockPick.mockResolvedValue({ uri: 'file:///pick.jpg', width: 1200, height: 800 });
    mockPrepare.mockRejectedValueOnce(new Error('no room'));
    await show(<ThreadScreen kind="direct" id="d1" />);
    await fireEvent.press(await screen.findByTestId('chat-photo'));
    await screen.findByTestId('chat-photo-preview');
    expect(mockPrepare).toHaveBeenCalledTimes(1);
    expect(mockUpload).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    await screen.findByTestId('chat-photo-problem');
    expect(mockUpload).not.toHaveBeenCalled();
    mockUpload.mockResolvedValue({ url: PHOTO, bytes: 9 });
    mockChats.sendDirect.mockResolvedValue(line('m2', 2, { authorId: 'me', mine: true, kind: 'IMAGE', attachments: [PHOTO] }));
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(mockPrepare).toHaveBeenCalledTimes(2);
  });

  it('a photo closed while it uploads is not sent', async () => {
    await open();
    mockPick.mockResolvedValue({ uri: 'file:///pick.heic', width: 400, height: 300 });
    let done: (x: { url: string }) => void = () => undefined;
    mockUpload.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await fireEvent.press(screen.getByTestId('chat-photo'));
    await fireEvent.press(await screen.findByTestId('chat-photo-send'));
    await waitFor(() => expect(mockUpload).toHaveBeenCalled());
    await fireEvent.press(screen.getByTestId('chat-photo-sheet-close'));
    await act(async () => done({ url: PHOTO }));
    expect(mockChats.sendDirect).not.toHaveBeenCalled();
  });

  it('leaving the gallery without a photo changes nothing', async () => {
    await open();
    mockPick.mockResolvedValue(null);
    await fireEvent.changeText(screen.getByTestId('chat-input'), 'Look');
    await fireEvent.press(screen.getByTestId('chat-photo'));
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(screen.queryByTestId('chat-photo-preview')).toBeNull();
    expect(screen.getByTestId('chat-input')).toHaveProp('value', 'Look');
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('a gallery that does not open says so and can be tried again', async () => {
    await open();
    mockPick.mockRejectedValueOnce(new Error('refused')).mockResolvedValue({ uri: 'file:///pick.heic', width: 400, height: 300 });
    await fireEvent.press(screen.getByTestId('chat-photo'));
    expect(await screen.findByText('Photo not sent')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByTestId('chat-photo-preview')).toBeTruthy();
    expect(mockPick).toHaveBeenCalledTimes(2);
  });

  it('while a photo uploads Send waits, then the photo is in the chat', async () => {
    await open();
    mockPick.mockResolvedValue({ uri: 'file:///pick.heic', width: 400, height: 300 });
    let done: (x: { url: string }) => void = () => undefined;
    mockUpload.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    mockChats.sendDirect.mockImplementation(async (_id: string, input: { body: string; clientId: string }) => ({ ...line('m9', 9, { authorId: 'me', mine: true, body: input.body, kind: 'IMAGE', attachments: [PHOTO] }), clientId: input.clientId }));
    const before = screen.getAllByTestId('chat-photo-image').length;
    await fireEvent.press(screen.getByTestId('chat-photo'));
    await fireEvent.changeText(await screen.findByTestId('chat-photo-caption'), 'From the top');
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('chat-photo-send')).toHaveProp('accessibilityState', expect.objectContaining({ busy: true, disabled: true }));
    await fireEvent.press(screen.getByTestId('chat-photo-send'));
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockChats.sendDirect).not.toHaveBeenCalled();
    await act(async () => done({ url: PHOTO }));
    await waitFor(() => expect(mockChats.sendDirect).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('From the top')).toBeTruthy();
    expect(screen.getAllByTestId('chat-photo-image')).toHaveLength(before + 1);
  });

  it('a closed chat offers no reply and no type field', async () => {
    await open({ canSend: false, blocked: true });
    expect(screen.queryByTestId('chat-input')).toBeNull();
    await hold('m1');
    await screen.findByTestId('message-menu');
    expect(screen.queryByTestId('chat-menu-reply')).toBeNull();
    expect(screen.getByTestId('chat-menu-report')).toBeTruthy();
  });

  it('the header opens the person: profile, shared pictures, and Block behind its question', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('chat-header'));
    const sheet = await screen.findByTestId('chat-sheet');
    expect(within(sheet).getByRole('header', { name: 'tester' })).toBeTruthy();
    expect(within(sheet).getByText('Test Person')).toBeTruthy();
    expect(within(within(sheet).getByTestId('chat-sheet-photos')).getAllByRole('imagebutton')).toHaveLength(1);
    expect(within(sheet).getByTestId('chat-menu-report')).toBeTruthy();
    await fireEvent.press(within(sheet).getByTestId('chat-menu-block'));
    expect(await screen.findByText('Block Test Person?')).toBeTruthy();
    expect(mockChats.block).not.toHaveBeenCalled();
  });

  it('the profile tile opens the profile; someone already blocked is not offered Block again', async () => {
    await open({ blocked: true, canSend: false });
    await fireEvent.press(screen.getByTestId('chat-menu'));
    await screen.findByTestId('chat-sheet');
    expect(screen.queryByTestId('chat-menu-block')).toBeNull();
    await fireEvent.press(screen.getByTestId('chat-sheet-profile'));
    expect(mockPush).toHaveBeenCalledWith('/members/tester');
  });
});

describe('a group chat', () => {
  const said = (id: string, minute: number, author: object, over: object = {}) => ({ id, body: `words ${id}`, kind: 'TEXT', attachments: [], pinned: false, createdAt: at(minute), author: { avatarUrl: null, isOrganizer: false, ...author }, replyTo: null, ...over });
  beforeEach(async () => {
    mockChats.group.mockResolvedValue({ id: 'g1', subjectType: 'ACTIVITY', title: 'Morning walk', image: null, kindLabel: 'Activity', href: '/activities/walk', canPost: true, enabled: true, muted: false, memberCount: 3, historyUntil: null, startsAt: '2026-12-22T07:00:00Z', lifecycle: 'UPCOMING', members: [{ id: 'me', name: 'me', avatarUrl: null }, { id: 'u3', name: 'ana', avatarUrl: null }, { id: 'hidden-2', name: 'Member', avatarUrl: null, anonymous: true }] });
    mockChats.groupHistory.mockResolvedValue({ items: [said('a', 1, { id: 'u3', name: '@ana' }), said('b', 2, { id: 'u3', name: '@ana' }), said('c', 3, { id: '', name: 'Member' }), said('v', 4, { id: 'u4', name: 'joe' }, { kind: 'VOICE', body: 'Voice message', attachments: ['https://res.cloudinary.com/demo/video/upload/v1/voice.webm'] })], hasMore: false });
    await show(<ThreadScreen kind="group" id="g1" />);
    await screen.findByText('words a');
  });

  it('names the author once per run, without "@", and offers voice as a play button', () => {
    expect(within(screen.getByTestId('chat-message-a')).getByText('ana')).toBeTruthy();
    expect(within(screen.getByTestId('chat-message-b')).queryByText('ana')).toBeNull();
    expect(screen.getByTestId('chat-voice')).toHaveProp('accessibilityLabel', 'Voice message');
  });

  it('pins the activity it belongs to', async () => {
    const strip = await screen.findByTestId('chat-linked');
    expect(within(strip).getByText(/22.* · Upcoming/)).toBeTruthy();
    await fireEvent.press(strip);
    expect(mockPush).toHaveBeenCalledWith('/activities/walk');
  });

  it('an author kept back by the server can be reported but not blocked; a named one can be both', async () => {
    await fireEvent(screen.getByTestId('chat-message-c'), 'longPress');
    await screen.findByTestId('message-menu');
    expect(screen.getByTestId('chat-menu-report')).toBeTruthy();
    expect(screen.queryByTestId('chat-menu-block')).toBeNull();
    await fireEvent.press(screen.getByTestId('message-menu-close'));
    await fireEvent(screen.getByTestId('chat-message-a'), 'longPress');
    expect(await screen.findByLabelText('Block ana')).toBeTruthy();
  });

  it('lists the members the server sent and opens only the named ones', async () => {
    await screen.findByTestId('chat-linked');
    await fireEvent.press(screen.getByTestId('chat-header'));
    await fireEvent.press(await screen.findByTestId('chat-member-hidden-2'));
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('chat-member-u3'));
    expect(mockPush).toHaveBeenCalledWith('/members/u3');
    await act(async () => undefined);
  });
});

describe('the rules behind the look', () => {
  it('knows what the last message is', () => {
    expect(previewKindOf('[image]')).toBe('photo');
    expect(previewKindOf('[document]')).toBe('file');
    expect(previewKindOf('Message removed')).toBe('removed');
    expect(previewKindOf('see [image] here')).toBeNull();
    expect(previewKindOf(null, 'TEXT')).toBeNull();
    expect(previewKindOf(null, 'VIDEO')).toBe('video');
  });

  it('dates a day in East Africa', () => {
    const now = Date.parse('2026-12-31T09:00:00Z');
    const words = { today: 'Today', yesterday: 'Yesterday' };
    expect(dayLabel('2026-12-30T21:30:00Z', 'en-GB', words, now)).toBe('Today');
    expect(dayLabel('2026-12-30T20:30:00Z', 'en-GB', words, now)).toBe('Yesterday');
    expect(dayLabel('2025-12-20T09:00:00Z', 'en-GB', words, now)).toMatch(/20 Dec.* 2025/);
  });

  it('groups a run by one author, never people the server does not name', () => {
    const m = (authorId: string, minute: number) => ({ authorId, mine: false, createdAt: at(minute) });
    expect(placeOf(m('u2', 2), m('u2', 1))).toEqual({ day: false, first: false });
    expect(placeOf(m('u3', 2), m('u2', 1))).toEqual({ day: false, first: true });
    expect(placeOf(m('', 2), m('', 1))).toEqual({ day: false, first: true });
    expect(placeOf(m('u2', 2), undefined)).toEqual({ day: true, first: true });
  });

  it('opens only members it may', () => {
    expect(canOpenMember({ id: 'u3', name: 'ana', avatarUrl: null }, 'me')).toBe(true);
    expect(canOpenMember({ id: 'me', name: 'me', avatarUrl: null }, 'me')).toBe(false);
    expect(canOpenMember({ id: 'o', name: 'Enhakkore', avatarUrl: null, official: true }, 'me')).toBe(false);
  });
});
