/** Connect an explicitly owned atom store to Vue's reactive scope. */
import { computed, type ComputedRef, type WritableComputedRef } from "vue";

import type { Atom, AtomUpdate, WritableAtom } from "./atom.ts";
import type { AtomStore } from "./create-store.ts";

/** Read an atom reactively. Pass the app's store explicitly to preserve request isolation. */
export function useAtomValue<Value>(store: AtomStore, target: Atom<Value>): ComputedRef<Value> {
  return computed(() => store.get(target));
}

/** Read and assign a writable value through a Vue computed ref. */
export function useAtom<Value>(
  store: AtomStore,
  target: WritableAtom<Value, AtomUpdate<Value>>,
): WritableComputedRef<Value> {
  return computed({
    get: () => store.get(target),
    set: (value) => store.set(target, Object.hasOwn(target, "initial") ? () => value : value),
  });
}
