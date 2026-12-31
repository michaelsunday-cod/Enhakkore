/* Pages side by side (Explore's tabs, the parts of a recap): they follow the finger and rubber-band at the ends. */
import { act, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { SectionPager, pageAfter } from '@/ui/SectionPager';

let progress: SharedValue<number>;
const onIndex = jest.fn();
function Pages({ start = 1, onPastStart }: { start?: number; onPastStart?: () => void }) {
  const [at, setAt] = useState(start);
  progress = useSharedValue(start);
  return (
    <GestureHandlerRootView>
      <SectionPager testID="p" index={at} progress={progress} onPastStart={onPastStart} onIndex={(i) => { onIndex(i); setAt(i); }} pages={['a', 'b', 'c'].map((k) => ({ key: k, render: () => <Text>{`page ${k}`}</Text> }))} />
    </GestureHandlerRootView>
  );
}
const swipe = async (x: number, speed = 0, end: number = State.END) => {
  await act(async () => fireGestureHandler(getByGestureTestId('p-pan') as never, [{ state: State.BEGAN, translationX: 0 }, { state: State.ACTIVE, translationX: 0 }, { translationX: x }, { state: end, translationX: x, velocityX: speed }] as never));
  // Once for the new page to be chosen, once for the glide to it.
  for (let i = 0; i < 2; i++) await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
};
beforeEach(() => { jest.useFakeTimers(); onIndex.mockClear(); });
afterEach(() => jest.useRealTimers());

test('one page at most per swipe, by where it would coast to', () => {
  expect(pageAfter(1, -40, 0, 400, 3)).toBe(1);
  expect(pageAfter(1, -170, 0, 400, 3)).toBe(2);
  expect(pageAfter(1, -40, -1200, 400, 3)).toBe(2);
  expect(pageAfter(1, 900, 5000, 400, 3)).toBe(0);
  expect(pageAfter(2, -900, -5000, 400, 3)).toBe(2);
});

test('a page is drawn when it is needed; the ones beside it a moment later', async () => {
  await render(<Pages start={0} />);
  expect(screen.getByText('page a')).toBeTruthy();
  expect(screen.queryByText('page b', { includeHiddenElements: true })).toBeNull();
  await act(async () => { await jest.advanceTimersByTimeAsync(1300); });
  expect(screen.getByText('page b', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByText('page c', { includeHiddenElements: true })).toBeNull();
});

test('a swipe turns the page; a small one springs back', async () => {
  await render(<Pages />);
  await swipe(-400);
  expect(onIndex).toHaveBeenLastCalledWith(2);
  expect(progress.value).toBeCloseTo(2, 1);
  onIndex.mockClear();
  await swipe(60);
  expect(onIndex).not.toHaveBeenCalled();
  expect(progress.value).toBeCloseTo(2, 1);
});

test('pulled past the first page it gives a little and returns, or closes what it is in', async () => {
  const close = jest.fn();
  const view = await render(<Pages start={0} />);
  await swipe(300);
  expect(onIndex).not.toHaveBeenCalled();
  expect(progress.value).toBeCloseTo(0, 1);
  await view.unmount();
  await render(<Pages start={0} onPastStart={close} />);
  await swipe(300);
  expect(close).toHaveBeenCalledTimes(1);
});
