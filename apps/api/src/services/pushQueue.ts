/**
 * Phone and browser alerts leave through here, a few at a time. Each one costs database look-ups and a call
 * to a push service, so an alert to a whole group must not start them all at once. An alert to one person
 * (a private message, a reply) does not wait behind a big group: groups never take the last places.
 */
const TOGETHER = 10;
const GROUPS_TOGETHER = 7;

type Job = () => Promise<unknown>;
/** A big alert waits as one short entry, whatever the number of people: `next` hands out its jobs one by one. */
type Group = { next: () => Promise<Job | null> };

const single: Job[] = [];
const groups: Group[] = [];
let running = 0;
let groupsRunning = 0;

const report = (error: unknown) => console.error('[push] not sent', error);

function start() {
  while (running < TOGETHER && single.length) {
    const job = single.shift()!;
    running += 1;
    void job().catch(report).finally(() => { running -= 1; start(); });
  }
  while (running < TOGETHER && groupsRunning < GROUPS_TOGETHER && groups.length) {
    // Groups take turns, so a small one is not held up by a big one.
    const group = groups.shift()!;
    running += 1;
    groupsRunning += 1;
    groups.push(group);
    void (async () => {
      const job = await group.next();
      if (job) return job();
      const at = groups.indexOf(group);
      if (at >= 0) groups.splice(at, 1);
    })()
      .catch(report)
      .finally(() => { running -= 1; groupsRunning -= 1; start(); });
  }
}

export function pushOne(job: Job) {
  single.push(job);
  start();
}

/** `pages` of people are looked up only when their turn comes; `find` returns the jobs of one page. */
export function pushGroup<T>(people: T[], page: number, find: (some: T[]) => Promise<Job[]>) {
  let at = 0;
  let ready: Job[] = [];
  let looking: Promise<void> | null = null;
  const next = async (): Promise<Job | null> => {
    while (!ready.length) {
      if (looking) { await looking; continue; }
      if (at >= people.length) return null;
      const some = people.slice(at, at + page);
      at += page;
      looking = find(some).then((jobs) => { ready = jobs; }, report).finally(() => { looking = null; });
      await looking;
    }
    return ready.shift()!;
  };
  groups.push({ next });
  start();
}
