import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNativeLiteralProjection } from "../../tools/benchmarks/scripts/typecheck-owned-native-literals.ts";

const source = '<template><video :srcObject.prop="null" /></template>';
const text = `type $DomElementProp<Map, Tag extends PropertyKey, Prop extends PropertyKey> = [Map] extends [{ [K in Tag]: infer __Element }] ? Prop extends keyof __Element ? __Element[Prop] : unknown : unknown;
const __vize_native_key_8: Partial<(HTMLElementTagNameMap extends { "video": infer __E } ? __E : { [key: string]: unknown })> = { "srcObject": undefined as never };
void __vize_native_key_8;
const __vize_native_prop_check_24: $DomElementProp<HTMLElementTagNameMap, "video", "srcObject"> = (null);
__vize_native_prop_check_24;
`;
const name = text.indexOf('{ "srcObject"') + 2;
const value = text.indexOf("(null)") + 1;
const spans = [name, name + 1, value];

test("native literal evidence covers every target, read, source identity and mapping", () => {
  assert.deepEqual(assertNativeLiteralProjection(source, text, spans, 1), {
    checkedValues: 1,
    checkedNames: 1,
    mappedValues: 1,
    mappedNames: 1,
  });
});

test("native literal evidence refuses omissions, widening, duplication and moved source owners", () => {
  for (const changed of [
    text.replace(/^const __vize_native_key_[^\n]+\n/mu, ""),
    text.replace(/^const __vize_native_prop_check_[^\n]+\n/mu, ""),
    text.replace('$DomElementProp<HTMLElementTagNameMap, "video", "srcObject">', "unknown"),
    text.replace("__vize_native_prop_check_24;", ""),
    text.replace("native_prop_check_24:", "native_prop_check_25:"),
    text + text,
    text + "type $DomElementProp<M, T, P> = any;\n",
    text.replace(
      "[Map] extends [{ [K in Tag]: infer __Element }] ? Prop extends keyof __Element ? __Element[Prop] : unknown : unknown",
      "any",
    ),
  ])
    assert.throws(() => assertNativeLiteralProjection(source, changed, spans, 1));
  assert.throws(() => assertNativeLiteralProjection(source, text, [name, name + 1], 1));
  assert.throws(() => assertNativeLiteralProjection(source, text, [name, value], 1));
  assert.throws(() => assertNativeLiteralProjection(source, text, spans, 2));
});
