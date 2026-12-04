/** Connect one explicitly supplied browser window to owned router history. */
import type { HistoryChange, RouterHistory } from "./history.ts";

interface HistoryStamp {
  readonly index: number;
  readonly session: string;
}

function objectState(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Router history requires object history state");
  return value as Record<string, unknown>;
}

function stampOf(state: Record<string, unknown>, key: string): HistoryStamp | undefined {
  if (!Object.hasOwn(state, key)) return undefined;
  const stamp = state[key];
  if (stamp === null || typeof stamp !== "object")
    throw new TypeError(`History state key is already owned: ${key}`);
  const record = stamp as Record<string, unknown>;
  if (
    !Number.isSafeInteger(record.index) ||
    (record.index as number) < 0 ||
    typeof record.session !== "string" ||
    !record.session
  ) {
    throw new TypeError(`Invalid router history state at ${key}`);
  }
  return { index: record.index as number, session: record.session };
}

/**
 * Own a popstate subscription and a namespaced index in native history state.
 * Existing object state is preserved on the current entry; new entries contain only router metadata.
 * Pass the window explicitly. Importing this module is safe on a server.
 */
export function createBrowserHistory(
  host: Window,
  options: { readonly stateKey?: string } = {},
): RouterHistory {
  const key = options.stateKey ?? "__vize_router";
  if (!key || key === "__proto__") throw new TypeError("Invalid router history state key");
  const initial = objectState(host.history.state);
  const existing = stampOf(initial, key);
  const session = existing?.session ?? host.crypto.getRandomValues(new Uint32Array(2)).join("-");
  let index = existing?.index ?? 0;
  let disposed = false;
  const listeners = new Set<(change: HistoryChange) => void>();

  function check(): void {
    if (disposed) throw new Error("Router history is disposed");
  }

  function localURL(href: string): string {
    const url = new URL(href, host.location.href);
    if (url.origin !== host.location.origin)
      throw new TypeError("Router history cannot navigate to another origin");
    return url.href;
  }

  function onPop(event: PopStateEvent): void {
    let stamp: HistoryStamp | undefined;
    try {
      stamp = stampOf(objectState(event.state), key);
    } catch {
      /* Foreign entries have no known traversal distance. */
    }
    const previous = index;
    if (stamp?.session === session) index = stamp.index;
    const change = {
      href: host.location.href,
      delta: stamp?.session === session ? index - previous : 0,
    };
    for (const listener of [...listeners]) if (listeners.has(listener)) listener(change);
  }

  host.history.replaceState({ ...initial, [key]: { index, session } }, "", host.location.href);

  return {
    current: () => host.location.href,
    push(href) {
      check();
      const next = index + 1;
      if (!Number.isSafeInteger(next))
        throw new RangeError("Router history index exceeded its safe integer range");
      host.history.pushState({ [key]: { index: next, session } }, "", localURL(href));
      index = next;
    },
    replace(href) {
      check();
      const state = objectState(host.history.state);
      host.history.replaceState({ ...state, [key]: { index, session } }, "", localURL(href));
    },
    go(delta) {
      check();
      if (!Number.isSafeInteger(delta) || delta < -2_147_483_648 || delta > 2_147_483_647)
        throw new TypeError("History delta must be a signed 32-bit integer");
      if (delta !== 0) host.history.go(delta);
    },
    listen(listener) {
      check();
      if (listeners.size === 0) host.addEventListener("popstate", onPop);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) host.removeEventListener("popstate", onPop);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      host.removeEventListener("popstate", onPop);
      listeners.clear();
    },
  };
}
