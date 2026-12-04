/** Lossless own-property graph for the public NAPI result, without invoking getters. */
export type Encoded =
  | { kind: "undefined" | "null" }
  | { kind: "boolean"; value: boolean }
  | { kind: "string" | "number" | "bigint"; value: string }
  | {
      kind: "symbol";
      id: number;
      description: Encoded;
      globalKey: Encoded;
      wellKnown: string | null;
    }
  | { kind: "reference"; id: number };
type Property = {
  key: Encoded;
  enumerable: boolean;
  configurable: boolean;
} & (
  | { kind: "data"; writable: boolean; value: Encoded }
  | { kind: "accessor"; get: Encoded; set: Encoded }
);
type Node = {
  id: number;
  kind: "object" | "array" | "function";
  prototype: { builtin: "Object.prototype" | "Array.prototype" | "Function.prototype" } | Encoded;
  extensible: boolean;
  ownKeys: Encoded[];
  properties: Property[];
  functionSource?: string;
};
export type OwnGraph = {
  schema: "vize.public-napi-own-graph";
  version: 1;
  root: Encoded;
  nodes: Node[];
};

/** No result fields are selected, renamed, coerced or omitted. Undefined differs from absent. */
export function captureOwnGraph(root: unknown): OwnGraph {
  const nodes: Node[] = [];
  const objects = new WeakMap<object, number>();
  const symbols = new Map<symbol, number>();
  function encode(value: unknown): Encoded {
    if (value === null) return { kind: "null" };
    switch (typeof value) {
      case "undefined":
        return { kind: "undefined" };
      case "boolean":
        return { kind: "boolean", value };
      case "string":
        return { kind: "string", value };
      case "number":
        return { kind: "number", value: Object.is(value, -0) ? "-0" : String(value) };
      case "bigint":
        return { kind: "bigint", value: String(value) };
      case "symbol": {
        let id = symbols.get(value);
        if (id === undefined) {
          id = symbols.size;
          symbols.set(value, id);
        }
        const wellKnown =
          Object.getOwnPropertyNames(Symbol).find(
            (name) => Object.getOwnPropertyDescriptor(Symbol, name)?.value === value,
          ) ?? null;
        return {
          kind: "symbol",
          id,
          description: encode(value.description),
          globalKey: encode(Symbol.keyFor(value)),
          wellKnown,
        };
      }
    }
    const object = value as object;
    const known = objects.get(object);
    if (known !== undefined) return { kind: "reference", id: known };
    const id = nodes.length;
    objects.set(object, id);
    const node: Node = {
      id,
      kind: typeof value === "function" ? "function" : Array.isArray(value) ? "array" : "object",
      prototype: { kind: "null" },
      extensible: Object.isExtensible(object),
      ownKeys: [],
      properties: [],
    };
    nodes.push(node);
    const prototype: unknown = Object.getPrototypeOf(object);
    node.prototype =
      prototype === Object.prototype
        ? { builtin: "Object.prototype" }
        : prototype === Array.prototype
          ? { builtin: "Array.prototype" }
          : prototype === Function.prototype
            ? { builtin: "Function.prototype" }
            : encode(prototype);
    if (typeof value === "function") node.functionSource = Function.prototype.toString.call(value);
    for (const key of Reflect.ownKeys(object)) {
      const descriptor = Object.getOwnPropertyDescriptor(object, key);
      if (!descriptor) throw new Error("Own key disappeared during the native packet snapshot");
      const encodedKey = encode(key);
      node.ownKeys.push(encodedKey);
      const common = {
        key: encodedKey,
        enumerable: descriptor.enumerable === true,
        configurable: descriptor.configurable === true,
      };
      node.properties.push(
        "value" in descriptor
          ? {
              ...common,
              kind: "data",
              writable: descriptor.writable === true,
              value: encode(descriptor.value),
            }
          : {
              ...common,
              kind: "accessor",
              get: encode(descriptor.get),
              set: encode(descriptor.set),
            },
      );
    }
    return { kind: "reference", id };
  }
  return { schema: "vize.public-napi-own-graph", version: 1, root: encode(root), nodes };
}
