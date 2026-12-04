import { effectScope, nextTick, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import { atom, derivedAtom, type Atom, type AtomGetter } from "./atom.ts";
import { createStore } from "./create-store.ts";
import { useAtom, useAtomValue } from "./use-atom.ts";
import StateExample from "./use-atom-example.vue";
import { counter } from "./use-atom.play.ts";

describe("atom stores", () => {
  it("preserves ref-valued atoms without reusing a store's container", () => {
    const initial = ref(1);
    const target = atom(initial);
    const first = createStore();
    const second = createStore();
    expect(first.get(target)).toBe(initial);
    const replacement = ref(2);
    first.set(target, replacement);
    expect(first.get(target)).toBe(replacement);
    expect(second.get(target)).toBe(initial);
    expect(initial.value).toBe(1);
  });

  it("assigns function values through computed refs while preserving derived writer arguments", () => {
    const store = createStore();
    const handler = atom<() => number>(() => 1);
    const replacement = () => 2;
    useAtom(store, handler).value = replacement;
    expect(store.get(handler)).toBe(replacement);
    expect(store.get(handler)()).toBe(2);
    const write = vi.fn();
    const derived = derivedAtom(() => replacement, write);
    useAtom(store, derived).value = replacement;
    expect(write).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), replacement);
  });

  it("preserves an operation failure alongside failures from committed-write notifications", () => {
    const store = createStore();
    const count = atom(0);
    const operation = new Error("operation");
    const notification = new Error("notification");
    const stop = store.subscribe(count, () => {
      throw notification;
    });
    let caught: unknown;
    try {
      store.batch(() => {
        store.set(count, 1);
        throw operation;
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AggregateError);
    const errors = (caught as AggregateError).errors;
    expect(errors[0]).toBe(operation);
    expect(errors[1].errors).toEqual([notification]);
    expect(store.get(count)).toBe(1);
    stop();
    expect(() =>
      store.batch(() => {
        throw undefined;
      }),
    ).toThrow();
  });

  it("removes queued subscriptions when their Vue scope ends inside a batch", () => {
    const store = createStore();
    const count = atom(0);
    const scope = effectScope();
    const listener = vi.fn();
    scope.run(() => store.subscribe(count, listener));
    store.batch(() => {
      store.set(count, 1);
      scope.stop();
    });
    store.set(count, 2);
    expect(listener).not.toHaveBeenCalled();
  });
  it("isolates shared definitions across applications, including undefined values", () => {
    const count = atom<number | undefined>(undefined);
    const first = createStore();
    const second = createStore();
    first.set(count, 7);
    expect(first.get(count)).toBe(7);
    expect(second.get(count)).toBeUndefined();
    expect(first.get(atom(false))).toBe(false);
  });

  it("evaluates lazily, caches derivations, and updates conditional dependencies", () => {
    const store = createStore();
    const left = atom(1);
    const right = atom(2);
    const chooseLeft = atom(true);
    const read = vi.fn((get: AtomGetter) => (get(chooseLeft) ? get(left) : get(right)));
    const selected = derivedAtom(read);
    expect(read).not.toHaveBeenCalled();
    expect(store.get(selected)).toBe(1);
    expect(store.get(selected)).toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
    store.set(right, 9);
    expect(store.get(selected)).toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
    store.set(chooseLeft, false);
    expect(store.get(selected)).toBe(9);
    store.set(left, 8);
    expect(store.get(selected)).toBe(9);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("batches nested writes and skips notifications when the final value is unchanged", () => {
    const store = createStore();
    const count = atom(0);
    const listener = vi.fn();
    const stop = store.subscribe(count, listener);
    store.batch(() => {
      store.set(count, 1);
      store.batch(() => store.set(count, 2));
      expect(store.get(count)).toBe(2);
      expect(listener).not.toHaveBeenCalled();
    });
    expect(listener).toHaveBeenCalledExactlyOnceWith(2, 0);
    store.batch(() => {
      store.set(count, 3);
      store.set(count, 2);
    });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    stop();
    store.set(count, 4);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("supports writable derivations and subscriber writes without dropping notifications", () => {
    const store = createStore();
    const first = atom(2);
    const second = atom(3);
    const sum = derivedAtom(
      (get) => get(first) + get(second),
      (_get, set, value: number) => {
        set(first, value - 3);
        set(second, 3);
      },
    );
    const seen: number[] = [];
    const stop = store.subscribe(sum, (value) => {
      seen.push(value);
      if (value === 10) store.set(first, 8);
    });
    store.set(sum, 10);
    expect(seen).toEqual([10, 11]);
    expect(store.get(sum)).toBe(11);
    stop();
  });

  it("detects read and write cycles and remains usable after an error", () => {
    const store = createStore();
    const cycle: Atom<number> = derivedAtom((get) => get(cycle));
    expect(() => store.get(cycle)).toThrow("Circular atom dependency");
    const circularWrite = derivedAtom(
      () => 0,
      (_get, set, value: number) => set(circularWrite, value),
    );
    expect(() => store.set(circularWrite, 1)).toThrow("Circular atom write");
    expect(store.get(atom(3))).toBe(3);
  });

  it("notifies all listeners when one fails and flushes committed writes after an exception", () => {
    const store = createStore();
    const count = atom(0);
    const first = store.subscribe(count, () => {
      throw new Error("subscriber");
    });
    const listener = vi.fn();
    const second = store.subscribe(count, listener);
    expect(() => store.set(count, 1)).toThrow(AggregateError);
    expect(listener).toHaveBeenCalledExactlyOnceWith(1, 0);
    first();
    expect(() =>
      store.batch(() => {
        store.set(count, 2);
        throw new Error("operation");
      }),
    ).toThrow("operation");
    expect(listener).toHaveBeenLastCalledWith(2, 1);
    second();
  });

  it("connects read and write computed refs to Vue without a global store", async () => {
    const scope = effectScope();
    const store = createStore();
    const count = atom(0);
    const doubled = derivedAtom((get) => get(count) * 2);
    const refs = scope.run(() => ({
      value: useAtom(store, count),
      doubled: useAtomValue(store, doubled),
    }))!;
    refs.value.value = 4;
    await nextTick();
    expect(refs.doubled.value).toBe(8);
    scope.stop();
  });

  it("runs the authored Musea interaction in a native browser", async () => {
    const screen = await render(StateExample);
    await runMuseaPlay(counter, screen.container);
  });
});

it("runs the exact Musea preview context in a native browser", async () => {
  const screen = await render(StateExample);
  await runMuseaPreviewPlay(counter, screen.container);
});
