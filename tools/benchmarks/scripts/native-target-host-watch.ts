/** Read-only readiness for the exact Chokidar bundled with pinned Vite8.4.0. */
import assert from "node:assert/strict";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setImmediate as yieldEventLoop } from "node:timers/promises";

export interface PinnedWatcher {
  _readyEmitted: boolean;
  _throttled: Map<string, Map<string, { count: number }>>;
  closed: boolean;
  getWatched(): Record<string, string[]>;
}

export function watcherReadiness(watcher: PinnedWatcher, file: string) {
  assert.equal(typeof watcher._readyEmitted, "boolean", "pinned watcher readiness is required");
  assert(watcher._throttled instanceof Map, "pinned watcher throttle inventory is required");
  assert.equal(typeof watcher.closed, "boolean", "pinned watcher lifetime is required");
  assert(!watcher.closed, "a closed watcher cannot acknowledge an edit");
  const changes = watcher._throttled.get("change");
  assert(changes === undefined || changes instanceof Map);
  const pending = changes?.get(file);
  const watched = watcher.getWatched()[path.dirname(file)]?.includes(path.basename(file)) === true;
  return {
    ready: watcher._readyEmitted,
    watched,
    changePending: pending !== undefined,
    suppressedChanges: pending?.count ?? 0,
  };
}

/** A fresh edit starts only when this actual file can produce a distinct notification. */
export async function awaitWatcherReady(watcher: PinnedWatcher, file: string, deadline: number) {
  const start = performance.now();
  const cpuStart = process.cpuUsage();
  const before = watcherReadiness(watcher, file);
  for (;;) {
    const state = watcherReadiness(watcher, file);
    assert(
      performance.now() < deadline,
      `watcher did not accept ${file}: ${JSON.stringify(state)}`,
    );
    if (state.ready && state.watched && !state.changePending) {
      const cpu = process.cpuUsage(cpuStart);
      return {
        before,
        after: state,
        wallMs: performance.now() - start,
        processCpuMs: (cpu.user + cpu.system) / 1000,
      };
    }
    // Observe the existing timer/scan state; do not clear it, alter it or sleep for a guessed interval.
    await yieldEventLoop();
  }
}
