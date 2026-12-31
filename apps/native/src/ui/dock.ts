import { BottomTabBarHeightContext } from 'expo-router/tabs';
import { useContext } from 'react';

/** The bottom bar: a rounded dock that floats over the page. */
export const DOCK = { height: 64, side: 12, gap: 10 } as const;

/** Under the dock: the phone's own bottom edge, or a little air. */
export const dockBottom = (inset: number) => Math.max(inset, DOCK.gap);

/** The room the bar takes at the bottom of a tab's page (0 on any other page): lists add it to the end of their content. */
export function useDockSpace(): number {
  return useContext(BottomTabBarHeightContext) ?? 0;
}
