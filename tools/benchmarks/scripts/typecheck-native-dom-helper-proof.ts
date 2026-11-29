/** Frozen semantic bodies behind the two admitted structural DOM lookups. */
import assert from "node:assert/strict";

const name =
  "type __vize_dom_name<Map, Tag extends string | number | symbol> = [Map] extends [{ [K in Tag]: infer Element }] ? Element : { [key: string]: unknown };";
const value =
  "type $DomElementProp<Map, Tag extends PropertyKey, Prop extends PropertyKey> = [Map] extends [{ [K in Tag]: infer __Element }] ? Prop extends keyof __Element ? __Element[Prop] : unknown : unknown;";
const compact = (text: string) => text.replace(/\s+/g, "").replace(/,([\]}>])/g, "$1");

function definitions(text: string, helper: string) {
  const escaped = helper.replaceAll("$", "\\$");
  const bindings = [
    ...text.matchAll(
      new RegExp(`\\b(?:type|interface|class|namespace|enum)\\s+${escaped}\\b`, "g"),
    ),
  ];
  const types = [...text.matchAll(new RegExp(`\\btype\\s+${escaped}\\b[^;]*;`, "g"))];
  assert.equal(bindings.length, types.length, "shadowed DOM helper binding");
  assert.ok(
    !new RegExp(`\\bimport\\b[^;]*${escaped}\\b`).test(text),
    "shadowed imported DOM helper",
  );
  return types.map((row) => compact(row[0]));
}

export function assertNativeDomNameHelper(text: string) {
  assert.deepEqual(
    definitions(text, "__vize_dom_name"),
    [compact(name)],
    "native-name helper body changed",
  );
}

export function assertNativeDomValueHelper(text: string, sdkGlobals?: string) {
  const local = definitions(text, "$DomElementProp");
  const admitted = [value, value.replaceAll("PropertyKey", "string | number | symbol")].map(
    compact,
  );
  if (local.length) {
    assert.equal(local.length, 1, "duplicate DOM value helper");
    assert.ok(admitted.includes(local[0]!), "native-value helper body changed");
  } else {
    assert.match(
      text,
      /import\s+type\s*\{\s*\}\s*from\s*["']vize\/virtual-ts-checker-strict["']\s*;/u,
      "missing installed SDK reference",
    );
    assert.ok(sdkGlobals, "shared DOM value checks require the source-owned SDK body");
    const global = definitions(sdkGlobals, "$DomElementProp");
    assert.equal(global.length, 1, "missing or duplicate SDK DOM value helper");
    assert.ok(admitted.includes(global[0]!), "SDK DOM value helper body changed");
  }
}
