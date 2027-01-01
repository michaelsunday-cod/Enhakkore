import { ApiError } from '@enhakkore/api-client';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { initI18n } from '@/core/i18n';
import SignInScreen from '../app/(auth)/index';

const mockSignIn = jest.fn();
jest.mock('@/core/session/SessionProvider', () => ({ useSession: () => ({ signIn: mockSignIn }) }));
jest.mock('expo-router', () => ({ Link: ({ children }: { children: unknown }) => children, router: { back: jest.fn() } }));

beforeAll(() => initI18n('en'));
beforeEach(() => mockSignIn.mockReset());

async function fillAndSubmit() {
  await fireEvent.changeText(screen.getByLabelText('Email'), 'member@example.com');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'correct horse');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign-in screen', () => {
  it('shows the 2FA code field when the API asks for it, then sends the code', async () => {
    mockSignIn.mockRejectedValueOnce(new ApiError(401, 'two_factor_required', 'Enter the code')).mockResolvedValueOnce(undefined);
    await render(<SignInScreen />);
    expect(screen.queryByTestId('two-factor-code')).toBeNull();
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByTestId('two-factor-code')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('two-factor-code'), '12 34 56');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(mockSignIn).toHaveBeenLastCalledWith('member@example.com', 'correct horse', '123456'));
  });

  it('shows a clear message for a wrong password', async () => {
    mockSignIn.mockRejectedValueOnce(new ApiError(401, 'error', 'Invalid email or password'));
    await render(<SignInScreen />);
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByTestId('sign-in-error')).toHaveTextContent(/do not match/));
  });

  // A busy phone can hand over the keyboard's Go before the last letters reach the form.
  it('the keyboard\'s Go sends what is in the box, not what the form had caught up with', async () => {
    mockSignIn.mockResolvedValueOnce(undefined);
    await render(<SignInScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'member@exam');
    await fireEvent(screen.getByLabelText('Email'), 'submitEditing', { nativeEvent: { text: 'member@example.com' } });
    await fireEvent.changeText(screen.getByLabelText('Password'), 'correct ho');
    await fireEvent(screen.getByLabelText('Password'), 'submitEditing', { nativeEvent: { text: 'correct horse' } });
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith('member@example.com', 'correct horse', undefined));
  });

  it('a tap on Sign in together with the last letters sends all of them', async () => {
    mockSignIn.mockResolvedValueOnce(undefined);
    await render(<SignInScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'member@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'correct ho');
    // Both handlers as they were on screen: nothing is drawn again between the letters and the tap.
    const type = screen.getByLabelText('Password').props.onChangeText;
    const tap = screen.getByRole('button', { name: 'Sign in' }).props.onClick;
    await act(async () => {
      type('correct horse');
      tap({ stopPropagation: () => undefined, preventDefault: () => undefined, nativeEvent: {} });
    });
    expect(mockSignIn).toHaveBeenCalledWith('member@example.com', 'correct horse', undefined);
  });

  it('the same holds for the code', async () => {
    mockSignIn.mockRejectedValueOnce(new ApiError(401, 'two_factor_required', 'Enter the code')).mockResolvedValueOnce(undefined);
    await render(<SignInScreen />);
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByTestId('two-factor-code')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('two-factor-code'), '1234');
    await fireEvent(screen.getByTestId('two-factor-code'), 'submitEditing', { nativeEvent: { text: '123456' } });
    await waitFor(() => expect(mockSignIn).toHaveBeenLastCalledWith('member@example.com', 'correct horse', '123456'));
  });
});
