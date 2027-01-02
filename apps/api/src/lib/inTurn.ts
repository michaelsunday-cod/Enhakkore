type Turn = { work: () => Promise<unknown>; same?: string };

const lines = new Map<string, Turn[]>();

/**
 * Runs pieces of work with the same key one after another, never together; different keys do not wait for
 * each other. A piece whose `same` matches one still waiting in the line is left out: the waiting one
 * already covers it. Never throws (`work` handles its own errors; anything left is logged).
 */
export function inTurn(key: string, work: () => Promise<unknown>, same?: string): void {
  const line = lines.get(key);
  if (line) {
    if (same === undefined || !line.some((turn) => turn.same === same)) line.push({ work, same });
    return;
  }
  const mine: Turn[] = [{ work, same }];
  lines.set(key, mine);
  void (async () => {
    for (let turn = mine.shift(); turn; turn = mine.shift()) {
      try {
        await turn.work();
      } catch (error) {
        console.error('[in turn] failed', error);
      }
    }
    lines.delete(key);
  })();
}
