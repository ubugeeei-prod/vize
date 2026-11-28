import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { sfcComponentPropDefaults } from "../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";

const directory = resolve(import.meta.dirname, "../../npm/fresco/src/components");
const filename = resolve(directory, "FrescoSlider.vue");
const component = readFileSync(filename, "utf8");
const contract = {
  filename: resolve(directory, "slider-types.ts"),
  text: readFileSync(resolve(directory, "slider-types.ts"), "utf8"),
};
const audit = (source = component, props = contract) =>
  sfcComponentPropDefaults(filename, source, "SliderProps", props);

void test("Slider raw defaults remain separate from later range and page-step fallbacks", () => {
  const records = audit();
  assert.equal(records.length, 17);
  assert.deepEqual(
    records.filter(({ name }) => ["modelValue", "pageStep", "formatValue"].includes(name)),
    [
      { name: "modelValue", documented: "0", runtime: "0" },
      { name: "pageStep", documented: "undefined", runtime: "undefined" },
      {
        name: "formatValue",
        documented: "(value) => String(value)",
        runtime: "(value) => String(value)",
      },
    ],
  );
  const changed = component.replace("pageStep,", "pageStep = 10,");
  assert.notEqual(changed, component);
  assert.deepEqual(
    audit(changed).filter(({ documented, runtime }) => documented !== runtime),
    [{ name: "pageStep", documented: "undefined", runtime: "10" }],
  );
});

void test("callback defaults require the exact closed number-to-String expression", () => {
  const expression = "(value: number) => String(value)";
  for (const replacement of [
    "(value: number) => String(value + 1)",
    "(value: number) => String(other)",
    "(value: number) => other(value)",
    "(value: number) => { return String(value); }",
    "async (value: number) => String(value)",
    "(value: number = 0) => String(value)",
    "(...value: number[]) => String(value)",
    "(String: number) => String(String)",
    "() => String(value)",
  ]) {
    const source = component.replace(expression, replacement);
    assert.notEqual(source, component);
    assert.throws(() => audit(source), /Unsupported SFC prop default/u, replacement);
  }
  for (const replacement of [
    "string",
    "(value?: number) => string",
    "(...value: number[]) => string",
    "<T>(value: number) => string",
    "(value: number) => number",
  ]) {
    const factoryType = contract.text.replace(
      "formatValue?: (value: number) => string",
      `formatValue?: ${replacement}`,
    );
    assert.notEqual(factoryType, contract.text);
    assert.throws(
      () => audit(component, { ...contract, text: factoryType }),
      /Unsupported SFC prop default/u,
    );
  }
  const shadowed = component.replace(
    '<script setup lang="ts">',
    '<script setup lang="ts">\nimport { String } from "./fake.js";',
  );
  assert.throws(() => audit(shadowed), /Shadowed Vue prop builtin: String/u);
});
