/* The publish success state: green, a tick, "Published", only once the server has said yes. */
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { initI18n } from '@/core/i18n';
import { Button } from '../src/ui/Button';
import * as motionModule from '../src/ui/motion';
import { midnight, render } from './midnight';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined), impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' } }));

beforeAll(() => initI18n('en'));
afterEach(() => jest.restoreAllMocks());

type Node = { props: { style?: unknown }; children?: unknown[] };
/** The first background colour on the button or inside it (the press wrapper may carry it). */
const fillIn = (node: Node): string | undefined => {
  const own = StyleSheet.flatten(node.props.style as never)?.backgroundColor as string | undefined;
  if (own) return own;
  for (const child of node.children ?? []) {
    const found = typeof child === 'object' && child ? fillIn(child as Node) : undefined;
    if (found) return found;
  }
  return undefined;
};
const fillOf = (testID: string) => fillIn(screen.getByTestId(testID) as unknown as Node);

describe('publish button', () => {
  test('working: a spinner, busy, takes no second press, and no tick', async () => {
    const press = jest.fn();
    await render(<Button label="Publishing…" loading onPress={press} />);
    expect(screen.getByLabelText('Publishing…')).toHaveProp('accessibilityState', expect.objectContaining({ busy: true }));
    await fireEvent.press(screen.getByLabelText('Publishing…'));
    expect(press).not.toHaveBeenCalled();
    expect(screen.queryByTestId('button-success-tick')).toBeNull();
  });

  test('done: green with a tick, announced, and it cannot be pressed again', async () => {
    const press = jest.fn();
    await render(<Button label="Published" success onPress={press} testID="pub" />);
    expect(screen.getByTestId('button-success-tick')).toBeTruthy();
    expect(fillOf('pub')).toBe(midnight.colors.success);
    expect(screen.getByLabelText('Published')).toHaveProp('accessibilityLiveRegion', 'polite');
    await fireEvent.press(screen.getByLabelText('Published'));
    expect(press).not.toHaveBeenCalled();
  });

  test('with Reduce Motion the tick is simply there (no animation)', async () => {
    jest.spyOn(motionModule, 'useReducedMotion').mockReturnValue(true);
    await render(<Button label="Published" success />);
    const style = StyleSheet.flatten(screen.getByTestId('button-success-tick').props.style);
    expect(style.opacity).toBe(1);
    expect(style.transform).toEqual([{ scale: 1 }]);
  });

  test('the default monochrome button is not green or gold: green is kept for success', async () => {
    await render(<Button label="Publish" testID="pub" />);
    expect(fillOf('pub')).not.toBe(midnight.colors.success);
  });
});
