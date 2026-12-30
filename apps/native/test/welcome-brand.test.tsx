/* The Get started ring, and the Google and Apple buttons that stay away until they work. */
import { WELCOME_FACES, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SPIN_MS } from '@enhakkore/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import en from '@/core/i18n/locales/en.json';
import { initI18n } from '@/core/i18n';
import { ProviderButtons } from '@/features/auth/ProviderButtons';
import { SIGN_IN_PROVIDERS } from '@/features/auth/providers';
import { WelcomeRing } from '@/features/onboarding/WelcomeRing';
import * as motionModule from '@/ui/motion';

const hidden = { includeHiddenElements: true };
const scene = () => screen.getByTestId('welcome-scene', hidden);
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeAll(() => initI18n('en'));
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Get started ring', () => {
  it('goes through all six things to do, one after another', async () => {
    jest.useFakeTimers();
    await render(<WelcomeRing size={300} />);
    expect(scene()).toHaveTextContent('Sports & fitness');
    await pass(WELCOME_SPIN_MS + WELCOME_SCENE_MS);
    for (const next of WELCOME_SCENES.slice(1)) {
      expect(scene()).toHaveTextContent(next.label);
      await pass(WELCOME_SCENE_MS);
    }
    expect(scene()).toHaveTextContent('Sports & fitness');
  });

  it('a tap moves it on and stops it turning by itself', async () => {
    jest.useFakeTimers();
    await render(<WelcomeRing size={300} />);
    await fireEvent.press(screen.getByTestId('welcome-ring'));
    expect(scene()).toHaveTextContent('Going out');
    await pass(30_000);
    expect(scene()).toHaveTextContent('Going out');
  });

  it('with reduced motion it stands still, and a tap still works', async () => {
    jest.useFakeTimers();
    jest.spyOn(motionModule, 'useReducedMotion').mockReturnValue(true);
    await render(<WelcomeRing size={300} />);
    await pass(30_000);
    expect(scene()).toHaveTextContent('Sports & fitness');
    await fireEvent.press(screen.getByTestId('welcome-ring'));
    expect(scene()).toHaveTextContent('Going out');
  });

  it('a screen reader hears everything at once', async () => {
    await render(<WelcomeRing size={300} />);
    const label = screen.getByTestId('welcome-ring').props.accessibilityLabel as string;
    for (const s of WELCOME_SCENES) expect(label).toContain(s.label);
  });

  it('one badge for each person, and the same names as the website', () => {
    for (const s of WELCOME_SCENES) {
      expect(s.badges).toHaveLength(WELCOME_FACES.length);
      expect(en.onboarding.scene[s.id]).toBe(s.label);
    }
  });
});

describe('Google and Apple', () => {
  it('nothing is shown while neither works', async () => {
    expect(SIGN_IN_PROVIDERS).toEqual([]);
    await render(<ProviderButtons providers={SIGN_IN_PROVIDERS} onStart={jest.fn()} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('a working one gets a named button that starts it', async () => {
    const onStart = jest.fn();
    const google = { id: 'google' as const, start: jest.fn(async () => undefined) };
    await render(<ProviderButtons providers={[google]} onStart={onStart} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(onStart).toHaveBeenCalledWith(google);
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
  });
});
