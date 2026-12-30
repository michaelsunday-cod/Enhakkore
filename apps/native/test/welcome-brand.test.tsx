/* The Get started ring, and the Google and Apple buttons that stay away until they work. */
import { WELCOME_REST_MS, WELCOME_SCENES, WELCOME_SCENE_MS, WELCOME_SEATS, WELCOME_SPIN_MS } from '@enhakkore/shared';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import en from '@/core/i18n/locales/en.json';
import { initI18n } from '@/core/i18n';
import { ProviderButtons } from '@/features/auth/ProviderButtons';
import { SIGN_IN_PROVIDERS } from '@/features/auth/providers';
import { WelcomeRing, useWelcomeSteps } from '@/features/onboarding/WelcomeRing';
import * as motionModule from '@/ui/motion';

function Ring() {
  return <WelcomeRing size={300} {...useWelcomeSteps()} />;
}

const hidden = { includeHiddenElements: true };
const scene = () => screen.getByTestId('welcome-scene', hidden);
const none = () => screen.queryByTestId('welcome-scene', hidden);
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeAll(() => initI18n('en'));
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Get started ring', () => {
  it('brings each bubble forward with its words, and back without them before the next', async () => {
    jest.useFakeTimers();
    await render(<Ring />);
    expect(none()).toBeNull();
    await pass(WELCOME_SPIN_MS + 300);
    for (const now of WELCOME_SCENES) {
      expect(scene()).toHaveTextContent(now.label);
      expect(screen.getByTestId('welcome-words', hidden)).toHaveTextContent(now.text);
      await pass(WELCOME_SCENE_MS);
      expect(none()).toBeNull();
      await pass(WELCOME_REST_MS);
    }
    expect(scene()).toHaveTextContent('Meet-ups');
  });

  it('a tap brings the next one forward and stops it moving by itself', async () => {
    jest.useFakeTimers();
    await render(<Ring />);
    await fireEvent.press(screen.getByTestId('welcome-ring'));
    expect(scene()).toHaveTextContent('Meet-ups');
    await fireEvent.press(screen.getByTestId('welcome-ring'));
    expect(scene()).toHaveTextContent('Group trips');
    await pass(30_000);
    expect(scene()).toHaveTextContent('Group trips');
  });

  it('with reduced motion the first is forward and stands still, and a tap still works', async () => {
    jest.useFakeTimers();
    jest.spyOn(motionModule, 'useReducedMotion').mockReturnValue(true);
    await render(<Ring />);
    await pass(30_000);
    expect(scene()).toHaveTextContent('Meet-ups');
    await fireEvent.press(screen.getByTestId('welcome-ring'));
    expect(scene()).toHaveTextContent('Group trips');
  });

  it('no picture is used twice', () => {
    expect(new Set(WELCOME_SCENES.map((s) => WELCOME_SEATS[s.id])).size).toBe(WELCOME_SCENES.length);
    const files = WELCOME_SCENES.map((s) => readFileSync(`${__dirname}/../assets/images/welcome/${s.id}.webp`).toString('base64'));
    expect(new Set(files).size).toBe(WELCOME_SCENES.length);
  });

  it('a screen reader hears everything at once', async () => {
    await render(<Ring />);
    const label = screen.getByTestId('welcome-ring').props.accessibilityLabel as string;
    for (const s of WELCOME_SCENES) expect(label).toContain(s.label);
  });

  it('says the same words as the website', () => {
    for (const s of WELCOME_SCENES) {
      expect(en.onboarding.scene[s.id]).toBe(s.label);
      expect(en.onboarding.sceneText[s.id]).toBe(s.text);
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
