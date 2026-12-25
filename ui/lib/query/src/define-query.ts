/** Describe a typed query without starting IO or creating a global cache. */

/** JSON-shaped key parts. Objects are compared structurally, with sorted property names. */
export type QueryKeyPart =
  | string
  | number
  | boolean
  | null
  | readonly QueryKeyPart[]
  | { readonly [key: string]: QueryKeyPart };
/** A query identity. Include every input used by the loader, including a user or tenant identity. */
export type QueryKey = readonly QueryKeyPart[];

/** Inputs owned by the client for one request attempt. */
export interface QueryContext {
  readonly signal: AbortSignal;
}

/** A typed cache entry definition. Definitions with the same key must return the same data type. */
export interface Query<Value> {
  readonly key: QueryKey;
  readonly load: (context: QueryContext) => Promise<Value>;
  /** Freshness in milliseconds. Defaults to zero; Infinity remains fresh until invalidated. */
  readonly staleTime?: number;
  /** Inactive retention in milliseconds. Defaults to five minutes. Infinity disables collection. */
  readonly gcTime?: number;
}

/** Define a query and infer its data from its loader. This function performs no IO. */
export function defineQuery<Value>(query: Query<Value>): Query<Value> {
  return query;
}

/** Encode a key deterministically, rejecting values JSON would silently erase or conflate. */
export function queryKey(key: QueryKey): string {
  const parents = new Set<object>();
  function encode(value: QueryKeyPart): string {
    if (value === null || typeof value === "string" || typeof value === "boolean")
      return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
    if (typeof value !== "object" || parents.has(value))
      throw new TypeError("Query keys must be finite, acyclic JSON values");
    if (
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    ) {
      throw new TypeError("Query keys must use plain objects");
    }
    if (Reflect.ownKeys(value).some((part) => typeof part === "symbol"))
      throw new TypeError("Query keys cannot contain symbols");
    parents.add(value);
    try {
      if (Array.isArray(value)) return `[${Array.from(value, (part) => encode(part)).join(",")}]`;
      const object = value as { readonly [key: string]: QueryKeyPart };
      return `{${Object.keys(object)
        .sort()
        .map((part) => `${JSON.stringify(part)}:${encode(object[part]!)}`)
        .join(",")}}`;
    } finally {
      parents.delete(value);
    }
  }
  if (!Array.isArray(key)) throw new TypeError("A query key must be an array");
  return encode(key);
}
