/**
 * An iPhone opens one window at a time and drops a window asked for while another is closing. Seen on the
 * iPhone SE check of 1 Jan 2027: "Block" in a member's menu closed the menu and the question never came.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../src/ui/theme';
import { ActionSheet } from '../src/ui/ActionSheet';
import { ConfirmProvider, useConfirm } from '../src/ui/useConfirm';
import { Button } from '../src/ui/Button';
import '../src/core/i18n';

const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
let answers: boolean[] = [];

function Member() {
  const [menu, setMenu] = useState(false);
  const confirm = useConfirm();
  return (
    <View>
      <Button label="More" testID="more" onPress={() => setMenu(true)} />
      <ActionSheet visible={menu} onClose={() => setMenu(false)} testID="menu" actions={[{ key: 'block', label: 'Block', icon: 'circle-x', danger: true, onPress: () => void confirm({ title: 'Block?', confirmLabel: 'Block', destructive: true }).then((yes) => answers.push(yes)) }]} />
    </View>
  );
}

/** How many windows are open at this moment. */
const windows = () => screen.queryAllByTestId(/-modal$/, { includeHiddenElements: true }).length;

beforeEach(() => {
  jest.useFakeTimers();
  answers = [];
});
afterEach(() => {
  jest.useRealTimers();
});

const open = async () => {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ConfirmProvider>
          <Member />
        </ConfirmProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByTestId('more'));
  await act(async () => void jest.advanceTimersByTime(500));
};

test('on an iPhone the question opens only once the menu is gone, and can be answered', async () => {
  expect(Platform.OS).toBe('ios');
  await open();
  expect(windows()).toBe(1);
  await fireEvent.press(screen.getByTestId('menu-block'));
  let most = windows();
  for (let ms = 0; ms < 1200; ms += 20) {
    await act(async () => void jest.advanceTimersByTime(20));
    most = Math.max(most, windows());
  }
  expect(most).toBe(1); // never two windows at once
  await fireEvent.press(screen.getByTestId('confirm-ok'));
  await act(async () => void jest.advanceTimersByTime(600));
  expect(answers).toEqual([true]);
});
