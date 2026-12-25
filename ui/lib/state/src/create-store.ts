/** Own atom values, derived computations, and subscriptions for one app or server request. */
import { computed, getCurrentScope, onScopeDispose, shallowRef, watch, type Ref } from "vue";

import type { Atom, AtomGetter, AtomSetter, ValueAtom } from "./atom.ts";

/** An isolated collection of atom values. There is no module-level default store. */
export interface AtomStore {
  /** Read a current value. Derived values are lazy and cached until their dependencies change. */
  readonly get: AtomGetter;
  /** Write a value or execute a writable derived atom's operation. */
  readonly set: AtomSetter;
  /** Subscribe to value changes. The callback is not called for the initial value. */
  subscribe<Value>(
    target: Atom<Value>,
    listener: (value: Value, previous: Value) => void,
  ): () => void;
  /** Coalesce subscription notifications until the outermost synchronous operation finishes. */
  batch<Result>(run: () => Result): Result;
}

/**
 * Create one store per application or server request. Values are shallow and updates are immutable.
 * Promise-valued atoms are supported as values; resolving a promise does not write the atom.
 */
export function createStore(): AtomStore {
  const values = new WeakMap<Atom<unknown>, Ref<unknown>>();
  const evaluating = new Set<Atom<unknown>>();
  const writing = new Set<Atom<unknown>>();
  const pending = new Set<() => void>();
  let depth = 0;
  let notifying = false;

  function valueRef<Value>(target: Atom<Value>): Ref<Value> {
    let reference = values.get(target);
    if (reference === undefined) {
      if (Object.hasOwn(target, "initial")) {
        reference = shallowRef<unknown>();
        reference.value = (target as ValueAtom<Value>).initial;
      } else reference = computed(() => target.read(get));
      values.set(target, reference);
    }
    return reference as Ref<Value>;
  }

  const get: AtomGetter = (target) => {
    if (evaluating.has(target)) throw new Error("Circular atom dependency");
    evaluating.add(target);
    try {
      return valueRef(target).value;
    } finally {
      evaluating.delete(target);
    }
  };

  function flush(): void {
    if (depth > 0 || notifying) return;
    notifying = true;
    const errors: unknown[] = [];
    try {
      while (pending.size > 0) {
        const callbacks = [...pending];
        pending.clear();
        for (const callback of callbacks) {
          try {
            callback();
          } catch (error) {
            errors.push(error);
          }
        }
      }
    } finally {
      notifying = false;
    }
    if (errors.length > 0) throw new AggregateError(errors, "Atom subscription failed");
  }

  function batch<Result>(run: () => Result): Result {
    depth++;
    let result!: Result;
    let failure: { readonly error: unknown } | undefined;
    try {
      result = run();
    } catch (error) {
      failure = { error };
    } finally {
      depth--;
    }
    try {
      flush();
    } catch (error) {
      if (failure)
        throw new AggregateError([failure.error, error], "Atom operation and subscription failed");
      throw error;
    }
    if (failure) throw failure.error;
    return result;
  }

  const set: AtomSetter = (target, update) => {
    batch(() => {
      if (Object.hasOwn(target, "initial")) {
        const reference = valueRef(target);
        reference.value = typeof update === "function" ? update(reference.value) : update;
        return;
      }
      if (writing.has(target)) throw new Error("Circular atom write");
      writing.add(target);
      try {
        target.write(get, set, update);
      } finally {
        writing.delete(target);
      }
    });
  };

  function subscribe<Value>(
    target: Atom<Value>,
    listener: (value: Value, previous: Value) => void,
  ): () => void {
    let active = true;
    let previous = get(target);
    const notify = () => {
      if (!active) return;
      const value = get(target);
      if (Object.is(previous, value)) return;
      const before = previous;
      previous = value;
      listener(value, before);
    };
    const stop = watch(
      () => get(target),
      () => {
        pending.add(notify);
        flush();
      },
      { flush: "sync" },
    );
    const dispose = () => {
      active = false;
      pending.delete(notify);
      stop();
    };
    if (getCurrentScope()) onScopeDispose(dispose);
    return dispose;
  }

  return { get, set, subscribe, batch };
}
