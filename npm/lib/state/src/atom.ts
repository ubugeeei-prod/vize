/** Define small, reusable state values and derived values without creating shared application state. */

/** Read another atom in the current store. Dependencies are tracked by Vue. */
export type AtomGetter = <Value>(target: Atom<Value>) => Value;

/** Write an atom in the current store. Read-only atoms cannot be passed here. */
export type AtomSetter = <Value, Update>(
  target: WritableAtom<Value, Update>,
  update: Update,
) => void;

/** A state definition. Create a store to give the definition a lifetime and a value. */
export interface Atom<Value> {
  /** Calculate a value from the atoms read by this function. */
  readonly read: (get: AtomGetter) => Value;
}

/** A definition with an explicit write operation. */
export interface WritableAtom<Value, Update> extends Atom<Value> {
  /** Update dependencies using this store's read and write operations. */
  readonly write: (get: AtomGetter, set: AtomSetter, update: Update) => void;
}

/** Replace a value, or calculate its replacement from its current value. */
export type AtomUpdate<Value> = Value | ((previous: Value) => Value);

/** A writable value with a separate copy of its reference in each store. Use immutable updates. */
export interface ValueAtom<Value> extends WritableAtom<Value, AtomUpdate<Value>> {
  /** Initial value. Object contents are not cloned or made deeply reactive. */
  readonly initial: Value;
}

/**
 * Define a writable atom. Definitions can be shared; values belong to each store.
 *
 * @example
 * const count = atom(0);
 * store.set(count, (previous) => previous + 1);
 */
export function atom<Value>(initial: Value): ValueAtom<Value> {
  const target: ValueAtom<Value> = {
    initial,
    read: (get) => get(target),
    write: (_get, set, update) => set(target, update),
  };
  return target;
}

/** Define a lazily evaluated, read-only value. Conditional reads change its dependencies. */
export function derivedAtom<Value>(read: (get: AtomGetter) => Value): Atom<Value>;
/** Define a derived value with a separately inferred write argument. */
export function derivedAtom<Value, Update>(
  read: (get: AtomGetter) => Value,
  write: (get: AtomGetter, set: AtomSetter, update: Update) => void,
): WritableAtom<Value, Update>;
export function derivedAtom<Value, Update>(
  read: (get: AtomGetter) => Value,
  write?: (get: AtomGetter, set: AtomSetter, update: Update) => void,
): Atom<Value> | WritableAtom<Value, Update> {
  return write === undefined ? { read } : { read, write };
}
