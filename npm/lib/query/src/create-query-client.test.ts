import { effectScope, nextTick, ref, watch } from "vue";
import { expect, it, vi } from "vitest";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import { defineQuery, queryKey, type QueryKey } from "./define-query.ts";
import { createQueryClient } from "./create-query-client.ts";
import { useQuery } from "./use-query.ts";
import { useMutation } from "./use-mutation.ts";
import QueryExample from "./use-query-example.vue";
import { sharedQuery } from "./use-query.play.ts";

it("retains a request started by an abort listener instead of orphaning its controller", async () => {
  const client = createQueryClient();
  let calls = 0;
  let replacement: Promise<number> | undefined;
  let replacementSignal: AbortSignal | undefined;
  const query = defineQuery({
    key: ["abort reentry"],
    load: ({ signal }): Promise<number> => {
      if (calls++ === 0)
        signal.addEventListener(
          "abort",
          () => {
            replacement = client.fetch(query, { force: true });
          },
          { once: true },
        );
      else replacementSignal = signal;
      return new Promise<number>(() => {});
    },
  });
  const first = client.fetch(query).catch((error: unknown) => error);
  await nextTick();
  const forced = client.fetch(query, { force: true });
  expect(forced).toBe(replacement);
  expect(await first).toBeInstanceOf(DOMException);
  await nextTick();
  expect(calls).toBe(2);
  client.dispose();
  expect(replacementSignal?.aborted).toBe(true);
  await expect(forced).rejects.toBeInstanceOf(DOMException);
});

it("does not let optimistic rollback overwrite a synchronous replacement cache write", () => {
  const client = createQueryClient();
  const query = defineQuery({ key: ["optimistic reentry"], load: async () => 0 });
  client.setData(query, 1);
  const stop = watch(
    client.state(query),
    (state) => {
      if (state.data === 2) client.setData(query, 4);
    },
    { flush: "sync" },
  );
  const rollback = client.optimistic(query, () => 2);
  expect(client.state(query).value.data).toBe(4);
  expect(rollback()).toBe(false);
  expect(client.state(query).value.data).toBe(4);
  stop();
  client.dispose();
});

it("keeps promise ownership when a synchronous state watcher cancels or replaces a request", async () => {
  for (const replace of [false, true]) {
    const client = createQueryClient();
    const query = defineQuery({ key: ["reentry"], load: async () => 42 });
    let reentered = false;
    let replacement: Promise<number> | undefined;
    const stop = watch(
      client.state(query),
      (state) => {
        if (!state.isFetching || reentered) return;
        reentered = true;
        if (replace) replacement = client.fetch(query, { force: true });
        else client.cancel();
      },
      { flush: "sync" },
    );
    const first = client.fetch(query).catch((error: unknown) => error);
    expect(await first).toBeInstanceOf(DOMException);
    stop();
    if (replacement) expect(await replacement).toBe(42);
    expect(await client.fetch(query)).toBe(42);
    expect(client.state(query).value).toMatchObject({
      status: "success",
      data: 42,
      isFetching: false,
    });
    client.dispose();
  }
});

it("settles cancellation even when a loader ignores its signal and never completes", async () => {
  const client = createQueryClient();
  const load = vi.fn(() => new Promise<never>(() => {}));
  const query = defineQuery({ key: ["uncooperative"], load });
  const operation = client.fetch(query).catch((error: unknown) => error);
  await nextTick();
  expect(load).toHaveBeenCalledOnce();
  client.cancel();
  expect(await operation).toBeInstanceOf(DOMException);
  expect(client.state(query).value).toMatchObject({ status: "idle", isFetching: false });
  client.dispose();
});

it("keeps invalidation authoritative over optimistic rollback and transferred snapshots", async () => {
  const client = createQueryClient();
  const restored = createQueryClient();
  const load = vi.fn(async () => 3);
  const query = defineQuery({ key: ["fresh"], load, staleTime: Infinity });
  client.setData(query, 1);
  const rollback = client.optimistic(query, () => 2);
  await client.invalidate();
  expect(rollback()).toBe(false);
  expect(client.state(query).value.invalidated).toBe(true);
  expect(client.dehydrate()).toEqual([]);
  await client.fetch(query);
  restored.hydrate(client.dehydrate());
  expect(await restored.fetch(query)).toBe(3);
  expect(load).toHaveBeenCalledTimes(1);
  client.dispose();
  restored.dispose();
});

it("keeps disabled observers connected through manual fetch and zero-time collection", async () => {
  const scope = effectScope();
  const client = createQueryClient();
  const load = vi.fn(async () => 42);
  const query = defineQuery({ key: ["disabled"], load, gcTime: 0 });
  const observer = scope.run(() => useQuery(client, query, { enabled: false }))!;
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(observer.state.value.status).toBe("idle");
  expect(await observer.refetch()).toBe(42);
  expect(observer.data.value).toBe(42);
  await client.invalidate();
  expect(load).toHaveBeenCalledTimes(1);
  expect(observer.state.value.invalidated).toBe(true);
  scope.stop();
  await expect(observer.refetch()).rejects.toThrow("stopped");
  client.dispose();
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it("canonicalizes structural keys and rejects values that would collide silently", () => {
  expect(queryKey(["users", { page: 1, sort: "name" }])).toBe(
    queryKey(["users", { sort: "name", page: 1 }]),
  );
  const sparse: unknown[] = [];
  sparse.length = 2;
  const invalid = [[undefined], [NaN], [new Date()], [Symbol("key")], [() => 1], sparse];
  for (const key of invalid) expect(() => queryKey(key as QueryKey)).toThrow(TypeError);
  const cycle: unknown[] = [];
  cycle.push(cycle);
  expect(() => queryKey(cycle as QueryKey)).toThrow("acyclic");
});

it("deduplicates active work and honors freshness without sharing between clients", async () => {
  const pending = deferred<number>();
  const load = vi.fn(() => pending.promise);
  const query = defineQuery({ key: ["count"], load, staleTime: Infinity });
  const first = createQueryClient();
  const second = createQueryClient();
  const a = first.fetch(query);
  const b = first.fetch(query);
  expect(a).toBe(b);
  await nextTick();
  expect(load).toHaveBeenCalledTimes(1);
  pending.resolve(4);
  expect(await a).toBe(4);
  expect(await first.fetch(query)).toBe(4);
  expect(load).toHaveBeenCalledTimes(1);
  expect(second.state(query).value.status).toBe("idle");
  first.dispose();
  second.dispose();
});

it("cancels superseded work and never allows an older result to overwrite a newer one", async () => {
  const old = deferred<string>();
  const recent = deferred<string>();
  let count = 0;
  const signals: AbortSignal[] = [];
  const query = defineQuery({
    key: ["item"],
    load: ({ signal }) => {
      signals.push(signal);
      return count++ === 0 ? old.promise : recent.promise;
    },
  });
  const client = createQueryClient();
  const first = client.fetch(query).catch((error: unknown) => error);
  await nextTick();
  const second = client.fetch(query, { force: true });
  await nextTick();
  expect(signals[0]!.aborted).toBe(true);
  recent.resolve("new");
  await second;
  old.resolve("old");
  expect(await first).toBeInstanceOf(DOMException);
  expect(client.state(query).value.data).toBe("new");
  client.dispose();
});

it("invalidates active entries and retains prior data on a failed refresh", async () => {
  let value = 1;
  const load = vi.fn(async () => value);
  const query = defineQuery({ key: ["count"], load, staleTime: Infinity });
  const client = createQueryClient();
  const release = client.retain(query);
  await client.fetch(query);
  value = 2;
  await client.invalidate((key) => key[0] === "count");
  expect(client.state(query).value.data).toBe(2);
  load.mockRejectedValueOnce(new Error("offline"));
  await expect(client.fetch(query, { force: true })).rejects.toThrow("offline");
  expect(client.state(query).value).toMatchObject({ status: "error", data: 2, isFetching: false });
  release();
  client.dispose();
});

it("rolls back an optimistic update only when no subsequent write has replaced it", () => {
  const client = createQueryClient();
  const query = defineQuery({ key: ["count"], load: async () => 0 });
  client.setData(query, 1);
  const undo = client.optimistic(query, (value) => (value ?? 0) + 1);
  expect(client.state(query).value.data).toBe(2);
  expect(undo()).toBe(true);
  expect(undo()).toBe(false);
  expect(client.state(query).value.data).toBe(1);
  const older = client.optimistic(query, () => 3);
  client.setData(query, 4);
  expect(older()).toBe(false);
  expect(client.state(query).value.data).toBe(4);
  client.dispose();
});

it("hydrates only successful newer values and keeps active requests and local writes", async () => {
  const server = createQueryClient();
  const browser = createQueryClient();
  const query = defineQuery({
    key: ["article", 1],
    load: async () => ({ title: "server" }),
    staleTime: Infinity,
  });
  await server.fetch(query);
  const snapshot = server.dehydrate();
  browser.hydrate(JSON.parse(JSON.stringify(snapshot)));
  expect(browser.state(query).value.data).toEqual({ title: "server" });
  browser.setData(query, { title: "local" });
  browser.hydrate(snapshot);
  expect(browser.state(query).value.data).toEqual({ title: "local" });
  const pending = deferred<{ title: string }>();
  const active = browser.fetch({ ...query, load: () => pending.promise }, { force: true });
  browser.hydrate([{ ...snapshot[0]!, updatedAt: Date.now() + 1000 }]);
  pending.resolve({ title: "active" });
  await active;
  expect(browser.state(query).value.data).toEqual({ title: "active" });
  server.dispose();
  browser.dispose();
});

it("collects inactive entries but keeps subscribed entries and supports idempotent release", async () => {
  const client = createQueryClient();
  const query = defineQuery({ key: ["temporary"], load: async () => 1, gcTime: 0 });
  const release = client.retain(query);
  await client.fetch(query);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(client.state(query).value.data).toBe(1);
  release();
  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(client.state(query).value.status).toBe("idle");
  client.dispose();
  client.dispose();
  expect(() => client.state(query)).toThrow("disposed");
});

it("switches reactive keys, honors enabled, and releases the last observer on unmount", async () => {
  const client = createQueryClient();
  const id = ref(1);
  const enabled = ref(false);
  const inputs: number[] = [];
  const signals: AbortSignal[] = [];
  const scope = effectScope();
  const result = scope.run(() =>
    useQuery(
      client,
      () =>
        defineQuery({
          key: ["user", id.value],
          load: async ({ signal }) => {
            signals.push(signal);
            inputs.push(id.value);
            return id.value;
          },
        }),
      { enabled },
    ),
  )!;
  await nextTick();
  expect(inputs).toEqual([]);
  enabled.value = true;
  await vi.waitFor(() => expect(result.data.value).toBe(1));
  id.value = 2;
  await vi.waitFor(() => expect(result.data.value).toBe(2));
  expect(inputs).toEqual([1, 2]);
  scope.stop();
  await expect(result.refetch()).rejects.toThrow("stopped");
  expect(signals).toHaveLength(2);
  client.dispose();
});

it("shares a pending request across views and cancels it only after the last view leaves", async () => {
  const client = createQueryClient();
  const pending = deferred<number>();
  let signal!: AbortSignal;
  const load = vi.fn((context: { signal: AbortSignal }) => {
    signal = context.signal;
    return pending.promise;
  });
  const query = defineQuery({ key: ["shared"], load });
  const a = effectScope();
  const b = effectScope();
  a.run(() => useQuery(client, query));
  b.run(() => useQuery(client, query));
  await nextTick();
  expect(load).toHaveBeenCalledTimes(1);
  a.stop();
  expect(signal.aborted).toBe(false);
  b.stop();
  expect(signal.aborted).toBe(true);
  pending.resolve(1);
  await nextTick();
  client.dispose();
});

it("keeps concurrent mutation results ordered and cancels on scope disposal", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const scope = effectScope();
  const mutation = scope.run(() =>
    useMutation((_signal, id: number) => (id === 1 ? first.promise : second.promise)),
  )!;
  const a = mutation.mutate(1);
  const b = mutation.mutate(2);
  expect(mutation.pending.value).toBe(2);
  second.resolve("new");
  await b;
  first.resolve("old");
  await a;
  expect(mutation.data.value).toBe("new");
  expect(mutation.pending.value).toBe(0);
  scope.stop();
  await expect(mutation.mutate(3)).rejects.toThrow("disposed");
});

it("runs the authored shared-query Musea interaction", async () => {
  const screen = await render(QueryExample);
  await runMuseaPlay(sharedQuery, screen.container);
});

it("runs the exact Musea preview context in a native browser", async () => {
  const screen = await render(QueryExample);
  await runMuseaPreviewPlay(sharedQuery, screen.container);
});
