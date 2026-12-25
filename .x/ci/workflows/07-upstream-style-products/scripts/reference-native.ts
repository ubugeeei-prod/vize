// Independent reference-native representation. This never imports provider.ts.
import { inspect } from "node:util";
import { json, string, type Json } from "./literal-style-io.ts";
export function read(value: unknown, name: string): unknown {
  if (value === null || (typeof value !== "object" && typeof value !== "function"))
    return undefined;
  const result: unknown = Reflect.get(value, name);
  return result;
}
const optional = (value: unknown): string | null =>
  value === undefined || value === null ? null : string(value, "native string");
export function nativeSnapshot(value: unknown): Json {
  switch (typeof value) {
    case "undefined":
      return { kind: "undefined" };
    case "string":
      return { kind: "string", text: value };
    case "boolean":
      return { kind: "boolean", value };
    case "number": {
      if (Number.isNaN(value)) return { kind: "nan" };
      if (value === Infinity) return { kind: "positive-infinity" };
      if (value === -Infinity) return { kind: "negative-infinity" };
      return { kind: "number", value };
    }
    case "object": {
      if (value === null) return { kind: "null" };
      if (Array.isArray(value)) {
        const entries: Json[] = [];
        for (let index = 0; index < value.length; index++)
          entries.push({
            index,
            present: Object.hasOwn(value, index),
            native: nativeSnapshot(value[index]),
          });
        return { kind: "array", entries };
      }
      return {
        kind: "object",
        fields: Object.getOwnPropertyNames(value).map((key) => ({
          key,
          native: nativeSnapshot(read(value, key)),
        })),
      };
    }
    default:
      throw new Error("Unsupported native diagnostic primitive");
  }
}
export function referenceError(error: unknown): Json {
  const text = String(error);
  const stack = optional(read(error, "stack"));
  const rawInspection = inspect(error, {
    colors: false,
    depth: null,
    maxArrayLength: null,
    maxStringLength: null,
    getters: false,
  });
  process.stderr.write(text + "\n");
  if (stack !== null) process.stderr.write(stack + "\n");
  process.stderr.write(rawInspection + "\n");
  const native: Record<string, Json> = {};
  for (const key of [
    "type",
    "filename",
    "line",
    "column",
    "index",
    "callLine",
    "callExtract",
    "extract",
    "sassMessage",
    "sassStack",
    "lineno",
    "input",
  ]) {
    if (
      error !== null &&
      (typeof error === "object" || typeof error === "function") &&
      Reflect.has(error, key)
    )
      native[key] = nativeSnapshot(read(error, key));
  }
  const span = read(error, "span");
  if (span !== undefined && span !== null) {
    const location = (value: unknown): Json =>
      value === undefined || value === null
        ? null
        : json({
            offset: read(value, "offset"),
            line: read(value, "line"),
            column: read(value, "column"),
          });
    const url = read(span, "url");
    native.span = {
      text: optional(read(span, "text")),
      url: url instanceof URL ? url.href : optional(url),
      start: location(read(span, "start")),
      end: location(read(span, "end")),
    };
  }
  return {
    text,
    message: optional(read(error, "message")),
    name: optional(read(error, "name")),
    stack,
    rawInspection,
    publicNativeFields: native,
    ownPropertyNames:
      error !== null && typeof error === "object" ? Object.getOwnPropertyNames(error) : [],
    stackNormalization: "none; full raw caller frames retained and not yet producer-qualified",
  };
}
