# State

Define small atoms and give their values an explicit application or request lifetime.
Definitions contain no global store. Derived values use Vue's lazy dependency tracking;
object values stay shallow and should be replaced with immutable updates.

This source package is experimental and unpublished. Build its registry in this checkout:

```sh
node tools/commands/lib/build.ts npm/lib/state
vize lib --registry /path/to/vize/npm/lib/state pull state/use-atom --with-examples
```

Import the copied files in your application:

```ts
import { atom, derivedAtom } from "./composables/state/atom.ts";
import { createStore } from "./composables/state/create-store.ts";
import { useAtom, useAtomValue } from "./composables/state/use-atom.ts";

const count = atom(0);
const doubled = derivedAtom((get) => get(count) * 2);
const store = createStore();
const value = useAtom(store, count);
const total = useAtomValue(store, doubled);
value.value = 3; // total.value is 6
```

Create the store in app setup and provide it explicitly, or inject it using your own typed
Vue injection key. Create a fresh store for each server request. Sharing definitions is safe;
mutating an initial object's contents shares those mutations, so use `store.set` to replace values.

`derivedAtom(read, write)` infers the read value and write argument separately. `store.batch`
coalesces subscription notifications across synchronous writes, including nested writes. Reads
inside the batch see current values. A batch commits writes even if its callback throws; it is
not a transaction. Subscriber errors do not prevent other subscribers from receiving the change.

`store.subscribe` returns an idempotent stop function. Subscriptions observe only value changes
and skip a batch whose final value equals its starting value. Circular reads and writes report
an error. Promise-valued atoms preserve the promise as a value; query loading state belongs in
an explicitly owned query client.

The `atom`, `create-store`, and `use-atom` entries can be acquired independently. `--with-examples`
also copies the example's Art and Musea `play`, so its interaction can evolve with the fork.
Run `pnpm --dir npm/lib/state check` and `pnpm --dir npm/lib/state test` for strict inference
checks and Chromium Browser Mode, including the exact Musea preview context.
