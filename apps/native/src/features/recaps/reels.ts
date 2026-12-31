/** Where a card is on the screen. */
export interface Place { x: number; y: number; width: number; height: number }

/**
 * Between the feed and the full screen: a recap grows out of its card, the feed under
 * it keeps up as the member moves on, and closing goes back into the card of the last one.
 */
interface Feed {
  /** Brings this recap's card into view. */
  show: (id: string) => void;
  /** Where its card is now, or null when it is not on the screen. */
  place: (id: string) => Promise<Place | null>;
}

let feed: Feed | null = null;
let from: Place | null = null;

export function setFeed(next: Feed): () => void {
  feed = next;
  return () => {
    if (feed === next) feed = null;
  };
}
export const showInFeed = (id: string) => feed?.show(id);
export const placeInFeed = (id: string): Promise<Place | null> => feed?.place(id) ?? Promise.resolve(null);
export function growFrom(place: Place | null) {
  from = place;
}
export function takePlace(): Place | null {
  const p = from;
  from = null;
  return p;
}
