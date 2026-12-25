/** Own a request-isolated query cache, shared requests, cancellation, and inactive retention. */
import { shallowRef, shallowReadonly, type ShallowRef } from "vue";

import { queryKey, type Query, type QueryKey } from "./define-query.ts";

/** Query state retains previous data during refreshes and failures. */
export interface QueryState<Value> {
  readonly status: "idle" | "pending" | "success" | "error";
  readonly data: Value | undefined;
  readonly error: unknown;
  readonly isFetching: boolean;
  readonly updatedAt: number;
  readonly invalidated: boolean;
}

/** Successful entries transferable between independently created server and browser clients. */
export interface QuerySnapshot {
  readonly key: QueryKey;
  readonly data: unknown;
  readonly updatedAt: number;
}

/** An independently owned cache. Dispose it when its server request or application ends. */
export interface QueryClient {
  fetch<Value>(query: Query<Value>, options?: { readonly force?: boolean }): Promise<Value>;
  state<Value>(query: Query<Value>): Readonly<ShallowRef<QueryState<Value>>>;
  /** Retain an entry; disabled observers keep data alive without automatic invalidation fetches. */
  retain<Value>(query: Query<Value>, options?: { readonly enabled?: boolean }): () => void;
  setData<Value>(
    query: Query<Value>,
    update: NoInfer<Value> | ((previous: NoInfer<Value> | undefined) => NoInfer<Value>),
  ): void;
  /** Update optimistically. Rollback refuses to overwrite a subsequent cache write or invalidation. */
  optimistic<Value>(
    query: Query<Value>,
    update: (previous: NoInfer<Value> | undefined) => NoInfer<Value>,
  ): () => boolean;
  invalidate(match?: (key: QueryKey) => boolean): Promise<void>;
  cancel(match?: (key: QueryKey) => boolean): void;
  dehydrate(): readonly QuerySnapshot[];
  /** Restore newer entries only. Active fetches and newer local values always win. */
  hydrate(snapshot: readonly QuerySnapshot[]): void;
  dispose(): void;
}

interface Entry {
  readonly key: QueryKey;
  readonly state: ShallowRef<QueryState<unknown>>;
  query: Query<unknown>;
  promise?: Promise<unknown> | undefined;
  controller?: AbortController | undefined;
  timer?: ReturnType<typeof setTimeout> | undefined;
  observers: number;
  enabledObservers: number;
  revision: number;
}

const idle = (): QueryState<unknown> => ({
  status: "idle",
  data: undefined,
  error: undefined,
  isFetching: false,
  updatedAt: 0,
  invalidated: true,
});

/** Settle the operation on cancellation even when an application loader ignores its signal. */
function loadQuery<Value>(query: Query<Value>, signal: AbortSignal): Promise<Value> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return query.load({ signal });
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Create a cache per application or server request. No browser globals or singleton state are used. */
export function createQueryClient(): QueryClient {
  const entries = new Map<string, Entry>();
  let disposed = false;

  function check(): void {
    if (disposed) throw new Error("Query client is disposed");
  }

  function collect(entry: Entry): void {
    clearTimeout(entry.timer);
    if (entry.observers > 0 || entry.promise !== undefined || disposed) return;
    const duration = entry.query.gcTime ?? 300_000;
    if (duration === Infinity) return;
    entry.timer = setTimeout(() => {
      if (entry.observers === 0 && entry.promise === undefined) entries.delete(queryKey(entry.key));
    }, duration);
    // Inactive cache collection must not keep a server process alive.
    if (typeof entry.timer === "object" && "unref" in entry.timer) entry.timer.unref();
  }

  function entryFor<Value>(query: Query<Value>): Entry {
    check();
    for (const duration of [query.staleTime ?? 0, query.gcTime ?? 300_000]) {
      if (Number.isNaN(duration) || duration < 0)
        throw new RangeError("Query durations must be nonnegative");
    }
    const identity = queryKey(query.key);
    let entry = entries.get(identity);
    if (entry === undefined) {
      // Copy keys so later mutation by a caller cannot change the identity used for invalidation or hydration.
      const key: QueryKey = JSON.parse(identity);
      entry = {
        key,
        query: { ...query, key },
        state: shallowRef(idle()),
        observers: 0,
        enabledObservers: 0,
        revision: 0,
      };
      entries.set(identity, entry);
      collect(entry);
    } else {
      entry.query = { ...query, key: entry.key };
    }
    return entry;
  }

  function abort(entry: Entry): void {
    const controller = entry.controller;
    if (controller === undefined) return;
    entry.controller = undefined;
    entry.promise = undefined;
    controller.abort();
    if (entry.controller !== undefined) return;
    const state = entry.state.value;
    entry.state.value = {
      ...state,
      status: state.updatedAt > 0 ? "success" : "idle",
      error: undefined,
      isFetching: false,
    };
    collect(entry);
  }

  function fetchQuery<Value>(
    query: Query<Value>,
    options: { readonly force?: boolean } = {},
  ): Promise<Value> {
    const entry = entryFor(query);
    if (entry.promise !== undefined && !options.force) return entry.promise as Promise<Value>;
    const state = entry.state.value;
    if (
      !options.force &&
      state.status === "success" &&
      !state.invalidated &&
      Date.now() - state.updatedAt < (query.staleTime ?? 0)
    ) {
      return Promise.resolve(state.data as Value);
    }
    abort(entry);
    check();
    // Abort handlers may start a replacement synchronously. Keep that request reachable and deduplicated.
    if (entry.promise !== undefined) return entry.promise as Promise<Value>;
    clearTimeout(entry.timer);
    const controller = new AbortController();
    entry.controller = controller;
    const operation = loadQuery(query, controller.signal);
    const promise = operation
      .then(
        (data) => {
          controller.signal.throwIfAborted();
          if (entry.controller === controller) {
            entry.revision++;
            entry.state.value = {
              status: "success",
              data,
              error: undefined,
              isFetching: false,
              updatedAt: Date.now(),
              invalidated: false,
            };
          }
          return data;
        },
        (error: unknown) => {
          if (entry.controller === controller && !controller.signal.aborted) {
            entry.state.value = { ...entry.state.value, status: "error", error, isFetching: false };
          }
          throw controller.signal.aborted ? controller.signal.reason : error;
        },
      )
      .finally(() => {
        if (entry.controller === controller) {
          entry.controller = undefined;
          entry.promise = undefined;
          collect(entry);
        }
      });
    entry.promise = promise;
    entry.state.value = {
      ...entry.state.value,
      status: entry.state.value.updatedAt > 0 ? entry.state.value.status : "pending",
      error: undefined,
      isFetching: true,
    };
    return promise;
  }

  function write<Value>(
    query: Query<Value>,
    update: Value | ((previous: Value | undefined) => Value),
  ): number {
    const entry = entryFor(query);
    const data =
      typeof update === "function"
        ? (update as (previous: Value | undefined) => Value)(
            entry.state.value.data as Value | undefined,
          )
        : update;
    abort(entry);
    const revision = ++entry.revision;
    entry.state.value = {
      status: "success",
      data,
      error: undefined,
      isFetching: entry.controller !== undefined,
      updatedAt: Date.now(),
      invalidated: false,
    };
    collect(entry);
    return revision;
  }

  return {
    fetch: fetchQuery,
    state: <Value>(query: Query<Value>) =>
      shallowReadonly(entryFor(query).state) as Readonly<ShallowRef<QueryState<Value>>>,
    retain(query, options = {}) {
      const entry = entryFor(query);
      const enabled = options.enabled !== false;
      entry.observers++;
      if (enabled) entry.enabledObservers++;
      clearTimeout(entry.timer);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        entry.observers--;
        if (enabled) entry.enabledObservers--;
        if (entry.observers === 0) abort(entry);
        collect(entry);
      };
    },
    setData(query, update) {
      write(query, update);
    },
    optimistic(query, update) {
      const entry = entryFor(query);
      const previous = entry.state.value;
      const revision = write(query, update);
      return () => {
        if (disposed || entries.get(queryKey(entry.key)) !== entry || entry.revision !== revision)
          return false;
        abort(entry);
        if (entry.controller !== undefined || entry.revision !== revision) return false;
        entry.revision++;
        entry.state.value = {
          ...previous,
          status: previous.status === "pending" ? "idle" : previous.status,
          isFetching: false,
        };
        collect(entry);
        return true;
      };
    },
    async invalidate(match = () => true) {
      check();
      const active: Promise<unknown>[] = [];
      for (const entry of entries.values()) {
        if (!match(entry.key)) continue;
        entry.revision++;
        entry.state.value = { ...entry.state.value, invalidated: true };
        if (entry.enabledObservers > 0) active.push(fetchQuery(entry.query, { force: true }));
        else abort(entry);
      }
      await Promise.all(active);
    },
    cancel(match = () => true) {
      check();
      for (const entry of entries.values()) if (match(entry.key)) abort(entry);
    },
    dehydrate() {
      check();
      return [...entries.values()]
        .filter((entry) => entry.state.value.status === "success" && !entry.state.value.invalidated)
        .map((entry) => ({
          key: entry.key,
          data: entry.state.value.data,
          updatedAt: entry.state.value.updatedAt,
        }));
    },
    hydrate(snapshot) {
      check();
      for (const item of snapshot) {
        if (!Number.isFinite(item.updatedAt) || item.updatedAt <= 0)
          throw new TypeError("Invalid query snapshot timestamp");
        const identity = queryKey(item.key);
        const existing = entries.get(identity);
        if (
          existing?.promise ||
          (existing !== undefined && existing.state.value.updatedAt >= item.updatedAt)
        )
          continue;
        const entry =
          existing ?? entryFor({ key: item.key, load: () => Promise.resolve(item.data) });
        entry.revision++;
        entry.state.value = {
          status: "success",
          data: item.data,
          error: undefined,
          isFetching: false,
          updatedAt: item.updatedAt,
          invalidated: false,
        };
        collect(entry);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of entries.values()) {
        clearTimeout(entry.timer);
        abort(entry);
      }
      entries.clear();
    },
  };
}
