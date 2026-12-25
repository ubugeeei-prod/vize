/**
 * The time of the cases, which only moves when a step says so. With the real time an
 * answer would depend on how busy the computer is: a timer could go off a step early,
 * and Vue ignores an event that is as old as the listener that gets it.
 */
interface Timer {
  readonly id: number;
  readonly at: number;
  readonly run: () => void;
}

const real = { now: Date.now, setTimeout: globalThis.setTimeout, clear: globalThis.clearTimeout };

let time = 0;
let last = 0;
let timers: Timer[] = [];

/** Takes over the clock and the timers of this process. */
export function startClock(): void {
  time = 1_700_000_000_000;
  timers = [];
  Date.now = () => time;
  globalThis.setTimeout = ((
    run: (...values: unknown[]) => void,
    delay = 0,
    ...values: unknown[]
  ) => {
    timers.push({ id: ++last, at: time + Number(delay), run: () => run(...values) });
    return last;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: number) => {
    timers = timers.filter((timer) => timer.id !== id);
  }) as unknown as typeof clearTimeout;
}

/** Gives the real clock back. Timers that are left never go off. */
export function stopClock(): void {
  Date.now = real.now;
  globalThis.setTimeout = real.setTimeout;
  globalThis.clearTimeout = real.clear;
}

/** Lets Vue finish what it has queued. */
export async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
  time += 1;
}

/** Moves the clock, and runs every timer on the way when its time comes. */
export async function pass(duration: number): Promise<void> {
  const end = time + duration;
  for (;;) {
    const [next] = timers.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at || a.id - b.id);
    if (!next) break;
    timers = timers.filter((timer) => timer !== next);
    time = Math.max(time, next.at);
    next.run();
    await settle();
  }
  time = Math.max(time, end);
}

/** The value of `promise`, however long its timers take. */
export async function finish<T>(promise: Promise<T>): Promise<T> {
  let pending = true;
  const done = () => void (pending = false);
  promise.then(done, done);
  for (let turn = 0; pending && turn < 1000; turn++) {
    await settle();
    if (pending) await pass(1);
  }
  if (pending) throw new Error("A component never finished its setup");
  return promise;
}
