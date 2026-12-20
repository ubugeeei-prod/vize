import assert from "node:assert/strict";

// These repositories have no SFC. Pin real sources independently of the
// synthetic Vue probe and never count them as template-binding evidence.
const inputs = new Map<string, string>([
  ["docsify", "src/core/Docsify.js"],
  ["vue-native-core", "src/compiler/directives/bind.js"],
  ["wakapi", "static/assets/js/components/entity-filter.js"],
  ["petite-vue", "src/app.ts"],
]);

export function scriptInput(id: string) {
  const file = inputs.get(id);
  assert.ok(file, id + " needs an authored script for the zero-SFC lifecycle");
  return file;
}
