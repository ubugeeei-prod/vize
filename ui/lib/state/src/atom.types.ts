import { expectTypeOf } from "vitest";

import { atom, derivedAtom } from "./atom.ts";
import { createStore } from "./create-store.ts";
import { useAtomValue } from "./use-atom.ts";

const store = createStore();
const count = atom(0);
const label = derivedAtom((get) => String(get(count)));
expectTypeOf(store.get(count)).toEqualTypeOf<number>();
expectTypeOf(store.get(label)).toEqualTypeOf<string>();
expectTypeOf(useAtomValue(store, label).value).toEqualTypeOf<string>();
store.set(count, (previous) => previous + 1);
// @ts-expect-error A read-only atom cannot be written.
store.set(label, "bad");
// @ts-expect-error Primitive atom updates retain their value type.
store.set(count, "bad");
const writable = derivedAtom(
  (get) => get(count),
  (_get, set, update: { count: number }) => set(count, update.count),
);
store.set(writable, { count: 2 });
// @ts-expect-error Derived writes infer a separate update argument.
store.set(writable, 2);
