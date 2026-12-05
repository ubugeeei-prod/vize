import assert from "node:assert/strict";
import { test } from "node:test";

import { injectNuxtI18nHelpers } from "./i18n.ts";

void test("retains an exported translation binding used by setup", () => {
  const input = `export const $t = (key) => "authored:" + key;
export default { setup(__props) { return $t("hello"); } };`;
  assert.equal(injectNuxtI18nHelpers(input), input);
});

void test("retains exported function and destructured helper bindings", () => {
  const input = `export function $n(value) { return value.toFixed(2); }
export const { format: $d } = appDateFormatter;
export default { setup(__props) { return $n(1) + $d(new Date()); } };`;
  assert.equal(injectNuxtI18nHelpers(input), input);
});

void test("injects only helpers without an exported local binding", () => {
  const input = `export function $t(key) { return "authored:" + key; }
export default { setup(__props) { return $t("hello") + $d(new Date()); } };`;
  assert.equal(
    injectNuxtI18nHelpers(input),
    input.replace("setup(__props) {", "setup(__props) {\nconst { d: $d } = useI18n();\n"),
  );
});

void test("a re-export does not create a local helper binding", () => {
  const input = `export { translate as $t } from "./translate";
export default { setup(__props) { return $t("hello"); } };`;
  assert.equal(
    injectNuxtI18nHelpers(input),
    input.replace("setup(__props) {", "setup(__props) {\nconst { t: $t } = useI18n();\n"),
  );
});
