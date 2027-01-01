/* Leaving a recap that is not posted, with the real router: an earlier test stood in for it and missed that "Leave" never left. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Text } from 'react-native';
import { initI18n } from '@/core/i18n';
import { memoryStore, setStoreForTests } from '@/core/storage/store';
import { NewRecapScreen } from '@/features/recaps/NewRecapScreen';
import { ConfirmProvider } from '@/ui';

jest.mock('@/core/api', () => ({ api: { recaps: { eligibility: async () => ({ canPost: true, media: true, attended: true }) } }, client: {} }));

let client: QueryClient;
async function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await renderRouter({
    _layout: () => <QueryClientProvider client={client}><ConfirmProvider><Stack /></ConfirmProvider></QueryClientProvider>,
    index: () => <Text>Morning run</Text>,
    new: () => <NewRecapScreen activityId="a1" />,
  }, { initialUrl: '/' });
  await act(async () => router.push('/new' as never));
  return screen.findByLabelText('How was it?');
}

beforeAll(() => initI18n('en'));
beforeEach(() => setStoreForTests(memoryStore()));
afterEach(() => { client.clear(); setStoreForTests(null); });

it('"Leave" leaves, and asks only once', async () => {
  await fireEvent.changeText(await open(), 'So much fun');
  await act(async () => router.back());
  await fireEvent.press(await screen.findByTestId('ask-0'));
  await waitFor(() => expect(screen).toHavePathname('/'));
  // The question closes with a short fade; one asked again would stay.
  await waitFor(() => expect(screen.queryByTestId('ask-0')).toBeNull(), { timeout: 3000 });
});

it('"Cancel" stays with the words kept, and the next Back asks again', async () => {
  await fireEvent.changeText(await open(), 'So much fun');
  await act(async () => router.back());
  await fireEvent.press(await screen.findByTestId('ask-cancel'));
  expect(screen).toHavePathname('/new');
  expect(screen.getByDisplayValue('So much fun')).toBeTruthy();
  await act(async () => router.back());
  expect(await screen.findByTestId('ask-0')).toBeTruthy();
});

it('a recap with nothing added is left without a question', async () => {
  await open();
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/'));
  expect(screen.queryByTestId('ask-0')).toBeNull();
});
