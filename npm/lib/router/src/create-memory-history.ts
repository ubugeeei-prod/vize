/** Own navigation history without a browser, suitable for SSR, tests, and embedded applications. */

import type { HistoryChange, RouterHistory } from "./history.ts";

/** Create independent history entries and release all listeners when the owner ends. */
export function createMemoryHistory(initial = "/"): RouterHistory {
  const entries = [initial];
  const listeners = new Set<(change: HistoryChange) => void>();
  let index = 0;
  let disposed = false;
  function check(): void {
    if (disposed) throw new Error("Router history is disposed");
  }
  return {
    current: () => entries[index]!,
    push(href) {
      check();
      entries.splice(index + 1, entries.length, href);
      index++;
    },
    replace(href) {
      check();
      entries[index] = href;
    },
    go(delta) {
      check();
      if (!Number.isSafeInteger(delta)) throw new TypeError("History delta must be a safe integer");
      const next = index + delta;
      if (next === index || next < 0 || next >= entries.length) return;
      const previous = index;
      index = next;
      const change = { href: entries[index]!, delta: next - previous };
      for (const listener of [...listeners]) if (listeners.has(listener)) listener(change);
    },
    listen(listener) {
      check();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
