import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNativeValueProjection } from "../../tools/benchmarks/scripts/typecheck-native-value-proof.ts";
import { nativeMappingIndex } from "../../tools/benchmarks/scripts/typecheck-native-mapping-index.ts";

const target = '$DomElementProp<HTMLElementTagNameMap, "video", "srcObject">';
const ids = Array.from({ length: 513 }, (_, index) => 100 + index * 40);
let text =
  "type $DomElementProp<Map, Tag extends PropertyKey, Prop extends PropertyKey> = [Map] extends [{ [K in Tag]: infer __Element }] ? Prop extends keyof __Element ? __Element[Prop] : unknown : unknown;\n";
for (let first = 0; first < ids.length; first += 64) {
  const id = ids[first]!;
  text += `void (() => {\nlet __vize_native_prop_check_${id}: ${target} = (null);\n__vize_native_prop_check_${id};\n`;
  for (let index = first + 1; index < Math.min(first + 64, ids.length); index++)
    text += `__vize_native_prop_check_${id} = (null);\n`;
  text += "});\n";
}
function evidence(code: string) {
  const values = [...code.matchAll(/\(null\)/g)].map((row) => row.index + 1);
  return {
    spans: new Set(values),
    mappings: nativeMappingIndex(values.map((at, index) => [at, 4, 500 + ids[index]!, 4, 0]))!,
  };
}
function qualify(code: string) {
  const { spans, mappings } = evidence(code);
  assertNativeValueProjection(code, spans, ids, mappings, 500);
}

test("bounded scalar evidence retains all 513 constraints, source owners and nine scoped targets", () => {
  qualify(text);
});

test("bounded scalar evidence refuses missing checks, changed targets and untyped writes", () => {
  assert.throws(
    () => qualify(text.replace("__vize_native_prop_check_100 = (null);\n", "")),
    /every authored value/,
  );
  assert.throws(() => qualify(text.replace(target, "unknown")), /target was widened/);
  assert.throws(
    () =>
      qualify(
        text.replace(
          "__vize_native_prop_check_100 = (null);",
          "__vize_native_prop_check_100 = (null as any);",
        ),
      ),
    /unparsed native value write/,
  );
  assert.throws(() =>
    qualify(
      text.replace("let __vize_native_prop_check_100:", "const __vize_native_prop_check_100:"),
    ),
  );
  assert.throws(
    () =>
      qualify(
        text.replace(
          "__vize_native_prop_check_100 = (null);",
          "__vize_native_prop_check_2660 = (null);",
        ),
      ),
    /write escaped its explicit target/,
  );
});

test("bounded scalar evidence refuses writes moved across a chunk boundary and missing reads", () => {
  const write = "__vize_native_prop_check_100 = (null);\n";
  const moved = text
    .replace(write, "")
    .replace("});\nvoid (() => {\n", `});\n${write}void (() => {\n`);
  assert.throws(() => qualify(moved), /value escaped its isolated body/);
  assert.throws(
    () => qualify(text.replace("__vize_native_prop_check_100;\n", "")),
    /complete retained value reads/,
  );
});

test("bounded scalar evidence refuses absent, missing, shifted or ambiguous mapping tuples", () => {
  const { spans, mappings } = evidence(text);
  assert.throws(() => assertNativeValueProjection(text, spans, ids), /full source ownership/);
  const first = [...spans][0]!;
  const absent = new Map(mappings);
  absent.delete(first);
  assert.throws(() => assertNativeValueProjection(text, spans, ids, absent, 500));
  const shifted = new Map(mappings);
  shifted.set(first, [[first, 4, 601, 4, 0]]);
  assert.throws(() => assertNativeValueProjection(text, spans, ids, shifted, 500));
  const ambiguous = new Map(mappings);
  ambiguous.set(first, [
    [first, 4, 600, 4, 0],
    [first, 4, 601, 4, 0],
  ]);
  assert.throws(() => assertNativeValueProjection(text, spans, ids, ambiguous, 500));
});

test("bounded scalar evidence refuses a retained read outside or before its typed body", () => {
  const read = "__vize_native_prop_check_100;\n";
  assert.throws(() => qualify(read + text.replace(read, "")), /retained value read escaped/);
  const misplaced = text.replace(read, "").replace("void (() => {\n", "void (() => {\n" + read);
  assert.throws(() => qualify(misplaced), /retained value read escaped/);
});
