import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';

type Box = ComponentRef<typeof View>;

/** Where the opening's logo comes to rest: the mark in the top bar, or the one on the sign-in page. */
export interface Landing {
  box: RefObject<Box | null>;
  size: number;
  color: string;
}

let playing = false;
const landings: Landing[] = [];
const listeners = new Set<() => void>();

/** Whether the opening is on screen; the mark it lands on stays hidden meanwhile. */
export const introPlaying = () => playing;
export function setIntroPlaying(on: boolean) {
  if (playing === on) return;
  playing = on;
  listeners.forEach((tell) => tell());
}
export function onIntro(tell: () => void) {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
}

/** A mark offers itself as the landing place while it is on screen. */
export function landOn(landing: Landing) {
  landings.push(landing);
  return () => {
    landings.splice(landings.indexOf(landing), 1);
  };
}

export interface Spot {
  x: number;
  y: number;
  size: number;
  color: string;
}

/** The middle of the landing place inside `stage`, or null when there is none or the phone does not say in time. */
export function findLanding(stage: Box | null, answer: (spot: Spot | null) => void) {
  const landing = landings[landings.length - 1];
  const mark = landing?.box.current;
  if (!stage || !mark) return answer(null);
  let told = false;
  const tell = (spot: Spot | null) => {
    if (told) return;
    told = true;
    clearTimeout(wait);
    answer(spot);
  };
  const wait = setTimeout(() => tell(null), 60);
  stage.measureInWindow((sx, sy) =>
    mark.measureInWindow((x, y, width, height) => tell(width > 0 && height > 0 ? { x: x - sx + width / 2, y: y - sy + height / 2, size: landing.size, color: landing.color } : null)),
  );
}
