import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNativeNameProjection } from "../../tools/benchmarks/scripts/typecheck-owned-native-names.ts";

const projection =
  'let __vize_native_key_8: Partial<__vize_dom_name<HTMLElementTagNameMap, "video">> = { "srcObject": undefined as never };\nvoid __vize_native_key_8;\n__vize_native_key_8 = { "srcObject": undefined as never }; // __vize_native_key_site_41\n';
const anchors = (text: string) =>
  new Set([...text.matchAll(/"srcObject"/g)].flatMap((row) => [row.index, row.index + 1]));

test("reused native targets retain every source ID, explicit target, write, read and key anchor", () => {
  assertNativeNameProjection(projection, anchors(projection), [8, 41]);
  for (const mutate of [
    (text: string) =>
      text.replace('Partial<__vize_dom_name<HTMLElementTagNameMap, "video">>', "any"),
    (text: string) =>
      text.replace('Partial<__vize_dom_name<HTMLElementTagNameMap, "video">>', "unknown"),
    (text: string) => text.replace("__vize_native_key_8 =", "__vize_native_key_9 ="),
    (text: string) => text.replace("site_41", "site_8"),
    (text: string) => text.replace("void __vize_native_key_8;\n", ""),
    (text: string) => text.split("__vize_native_key_8 =")[0]!,
    (text: string) => text + text.split("\n")[2]! + "\n",
    (text: string) =>
      text.replace('"srcObject": undefined as never }; //', '"srcObject": undefined as any }; //'),
    (text: string) => text + "__vize_native_key_8 = anything;\n",
  ]) {
    const changed = mutate(projection);
    assert.throws(() => assertNativeNameProjection(changed, anchors(changed), [8, 41]));
  }
  const incomplete = anchors(projection);
  incomplete.delete(Math.max(...incomplete));
  assert.throws(() => assertNativeNameProjection(projection, incomplete, [8, 41]));
});
