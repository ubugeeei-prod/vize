import assert from "node:assert/strict";

// Complete immutable original wires pin this observer's expectations only.
// Production admission remains the genuine native callback and checked owner.
export const ORIGINAL_INLINE_STYLE_WIRES = [
  {
    id: "h3-inline-style-dynamic-binding-5989",
    history: "3932cf3e2451adb066b600c51a63c1164228fe0b",
    source: "<div :style=\"{ color: 'red' }\">text</div>",
    filename: "History.vue",
    entry: "template",
    rule: "vue/no-inline-style",
    vue_version: null,
    vapor: null,
    diagnostics: 0,
    fixes: 0,
  },
  {
    id: "h3-inline-style-component-static-only-5989",
    history: "3932cf3e2451adb066b600c51a63c1164228fe0b",
    source: "<MyComponent style=\"color:red\" :style=\"styles\" />",
    filename: "History.vue",
    entry: "template",
    rule: "vue/no-inline-style",
    vue_version: null,
    vapor: null,
    diagnostics: 1,
    fixes: 0,
  },
];

export function expectedInlineStyleReason(input: unknown, api: string) {
  assert(input !== null && typeof input === "object" && !Array.isArray(input));
  const id = "id" in input ? input.id : undefined;
  const original = ORIGINAL_INLINE_STYLE_WIRES.find((wire) => wire.id === id);
  assert(original, "only the two whole original inline-style template wires are registered");
  assert.deepEqual(input, original, "complete original inline-style input/options must stay exact");
  assert.equal(api, "--native-current-api");
  if (original.id === "h3-inline-style-dynamic-binding-5989") return null;
  return {
    api,
    entry: "template",
    kind: "UnsupportedContext",
    detail: "UnsupportedContext { span: Span { start: 0, end: 49 } }",
  };
}
