import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNativeNameProjection,
  nativeMappingIndex,
} from "../../tools/benchmarks/scripts/typecheck-owned-native-names.ts";

const projection =
  'type __vize_dom_name<Map, Tag extends string | number | symbol> = [Map] extends [{ [K in Tag]: infer Element }] ? Element : { [key: string]: unknown };\nlet __vize_native_key_8: Partial<__vize_dom_name<HTMLElementTagNameMap, "video">> = { "srcObject": undefined as never };\nvoid __vize_native_key_8;\n__vize_native_key_8 = { "srcObject": undefined as never };\n';
const anchors = (text: string) =>
  new Set([...text.matchAll(/"srcObject"/g)].flatMap((row) => [row.index, row.index + 1]));
const tuples = (text: string) =>
  [...text.matchAll(/"srcObject"/g)].map((row, index) => [
    row.index + 1,
    9,
    [8, 41][index] ?? 999,
    9,
    0,
  ]);

test("reused native targets retain every source ID, explicit target, write, read and key anchor", () => {
  assertNativeNameProjection(
    projection,
    anchors(projection),
    [8, 41],
    nativeMappingIndex(tuples(projection)),
  );
  assert.throws(() => assertNativeNameProjection(projection, anchors(projection), [8, 41]));
  for (const mutate of [
    (text: string) =>
      text.replace('Partial<__vize_dom_name<HTMLElementTagNameMap, "video">>', "any"),
    (text: string) =>
      text.replace('Partial<__vize_dom_name<HTMLElementTagNameMap, "video">>', "unknown"),
    (text: string) => text.replace("__vize_native_key_8 =", "__vize_native_key_9 ="),
    (text: string) => text.replace("let __vize_native_key_", "const __vize_native_key_"),
    (text: string) => text.replace("void __vize_native_key_8;\n", ""),
    (text: string) => text.split("__vize_native_key_8 =")[0]!,
    (text: string) => text + text.split("\n")[2]! + "\n",
    (text: string) =>
      text.replaceAll('"srcObject": undefined as never };', '"srcObject": undefined as any };'),
    (text: string) => text + "__vize_native_key_8 = anything;\n",
    (text: string) => text + "type __vize_dom_name<M, K> = any;\n",
    (text: string) =>
      text.replace(
        "[Map] extends [{ [K in Tag]: infer Element }] ? Element : { [key: string]: unknown }",
        "any",
      ),
  ]) {
    const changed = mutate(projection);
    assert.throws(() =>
      assertNativeNameProjection(
        changed,
        anchors(changed),
        [8, 41],
        nativeMappingIndex(tuples(changed)),
      ),
    );
  }
  const incomplete = anchors(projection);
  incomplete.delete(Math.max(...incomplete));
  assert.throws(() =>
    assertNativeNameProjection(
      projection,
      incomplete,
      [8, 41],
      nativeMappingIndex(tuples(projection)),
    ),
  );
  for (const mutate of [
    (rows: number[][]) => {
      rows[1]![2] = 8;
    },
    (rows: number[][]) => {
      rows[1]![1] = 8;
    },
    (rows: number[][]) => {
      rows[1]![4] = 1;
    },
    (rows: number[][]) => {
      rows.pop();
    },
    (rows: number[][]) => {
      rows.push([...rows[1]!.slice(0, 2), 8, 9, 0]);
    },
  ]) {
    const rows = tuples(projection);
    mutate(rows);
    assert.throws(() =>
      assertNativeNameProjection(
        projection,
        anchors(projection),
        [8, 41],
        nativeMappingIndex(rows),
      ),
    );
  }
});
