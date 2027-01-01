/* iPhone reads a pressable as one thing and hides what is inside it. A message with a photo, a
   recording or a file must let a screen reader reach that thing, and the message menu (Report) from it. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { initI18n } from '@/core/i18n';
import type { ChatMessage } from '@/features/chats/engine';
import { Bubble } from '@/features/chats/ThreadScreen';

jest.mock('@/core/api', () => ({ api: {} }));
jest.mock('expo-router', () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router };
});
const base: ChatMessage = { id: 'm1', clientId: null, authorId: 'u2', authorName: 'Asha', mine: false, kind: 'TEXT', body: 'Hello', attachments: [], createdAt: '2026-12-17T08:00:00.000Z', removed: false, replyTo: null, state: 'sent' };
const show = async (over: Partial<ChatMessage>) => {
  const onActions = jest.fn();
  await render(<Bubble message={{ ...base, ...over }} showName={false} locale="en" onFailed={jest.fn()} onActions={onActions} onOpenPhoto={jest.fn()} onOpenAttachment={jest.fn()} />);
  return onActions;
};
beforeAll(() => initI18n('en'));

it.each([
  ['a photo', 'chat-bubble-photo', { kind: 'IMAGE', body: 'At the top', attachments: ['https://files.example/a.jpg'] }],
  ['a recording', 'chat-voice', { kind: 'VOICE', body: 'Voice message', attachments: ['https://files.example/a.m4a'] }],
  ['a file', 'chat-file', { kind: 'DOCUMENT', body: 'notes.pdf', attachments: ['https://files.example/notes.pdf'] }],
] as const)('%s is reached by itself, with the message menu on it', async (_, id, over) => {
  const onActions = await show(over as unknown as Partial<ChatMessage>);
  expect(screen.getByTestId('chat-message-m1').props.accessible).toBe(false);
  await fireEvent(screen.getByTestId(id), 'accessibilityAction', { nativeEvent: { actionName: 'longpress' } });
  expect(onActions).toHaveBeenCalledTimes(1);
});

it('a message of words alone is still read as one thing, with its menu', async () => {
  const onActions = await show({});
  const whole = screen.getByTestId('chat-message-m1');
  expect(whole.props.accessible).toBe(true);
  await fireEvent(whole, 'accessibilityAction', { nativeEvent: { actionName: 'longpress' } });
  expect(onActions).toHaveBeenCalledTimes(1);
});
