import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  frescoSfcDefaultContracts,
  frescoSfcDefaults,
} from "../../docs/scripts/fresco-public-defaults/contracts.ts";
import { sfcComponentPropDefaults } from "../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";

const directory = resolve(import.meta.dirname, "../../npm/fresco/src/components");
const filename = resolve(directory, "FrescoDivider.vue");
const text = readFileSync(filename, "utf8");
const contract = {
  filename: resolve(directory, "layout-primitive-types.ts"),
  text: readFileSync(resolve(directory, "layout-primitive-types.ts"), "utf8"),
};
const audit = (component = text, source = contract) =>
  sfcComponentPropDefaults(filename, component, "DividerProps", source);
const actualDefaults = frescoSfcDefaults();

for (const { name, count } of frescoSfcDefaultContracts) {
  void test(`${name} documents all optional defaults from its actual public SFC`, () => {
    const records = actualDefaults[name];
    assert.ok(records);
    assert.equal(records.length, count);
    for (const record of records)
      assert.equal(record.documented, record.runtime, `${name}.${record.name}`);
  });
}

void test("literal SFC defaults and their documentation cannot drift independently", () => {
  const changed = text.replace('fg = "gray"', 'fg = "red"');
  assert.notEqual(changed, text);
  assert.deepEqual(
    audit(changed).filter(({ documented, runtime }) => documented !== runtime),
    [{ name: "fg", documented: '"gray"', runtime: '"red"' }],
  );
  const missing = contract.text.replace('@default "gray"', 'default "gray"');
  assert.notEqual(missing, contract.text);
  assert.deepEqual(
    audit(text, { ...contract, text: missing }).filter(
      ({ documented, runtime }) => documented !== runtime,
    ),
    [{ name: "fg", documented: null, runtime: '"gray"' }],
  );
  const duplicate = contract.text.replace(
    '@default "gray"',
    '@default "gray"\n   * @default "red"',
  );
  assert.throws(
    () => audit(text, { ...contract, text: duplicate }),
    /Duplicate SFC prop default: fg/u,
  );
});

void test("bound prop objects preserve implicit defaults and refuse mutable or wrapped bindings", () => {
  const file = resolve(directory, "FrescoTransform.vue");
  const source = readFileSync(file, "utf8");
  const props = {
    filename: resolve(directory, "text-utility-types.ts"),
    text: readFileSync(resolve(directory, "text-utility-types.ts"), "utf8"),
  };
  const check = (text: string, contract = props) =>
    sfcComponentPropDefaults(file, text, "TransformProps", contract);
  assert.deepEqual(check(source), [
    { name: "accessibilityLabel", documented: "undefined", runtime: "undefined" },
  ]);
  const mutable = source.replace("const props =", "let props =");
  assert.notEqual(mutable, source);
  assert.throws(() => check(mutable), /Expected a constant prop object binding/u);
  const wrapped = source.replace(
    "defineProps<TransformProps>()",
    "withDefaults(defineProps<TransformProps>(), { accessibilityLabel: 'Changed' })",
  );
  assert.notEqual(wrapped, source);
  assert.throws(() => check(wrapped), /Expected a direct typed prop binding/u);
  const changedType = props.text.replace(
    "accessibilityLabel?: string",
    "accessibilityLabel?: boolean",
  );
  assert.notEqual(changedType, props.text);
  assert.deepEqual(
    check(source, { ...props, text: changedType }).filter(
      ({ documented, runtime }) => documented !== runtime,
    ),
    [{ name: "accessibilityLabel", documented: "undefined", runtime: "false" }],
  );
});

void test("scroll component defaults remain bound to their own Vue source files", () => {
  const scrollFile = resolve(directory, "ScrollBox.vue");
  const scrollText = readFileSync(scrollFile, "utf8");
  const scrollContract = {
    filename: resolve(directory, "scroll-types.ts"),
    text: readFileSync(resolve(directory, "scroll-types.ts"), "utf8"),
  };
  for (const [before, after, name, runtime] of [
    ['scrollbarThumb = "█"', 'scrollbarThumb = "▓"', "scrollbarThumb", '"▓"'],
    ["focused = false", "focused = void 0", "focused", "undefined"],
  ]) {
    const mutation = scrollText.replace(before, after);
    assert.notEqual(mutation, scrollText);
    const changes = sfcComponentPropDefaults(
      scrollFile,
      mutation,
      "ScrollBoxProps",
      scrollContract,
    ).filter((record) => record.documented !== record.runtime);
    assert.equal(changes.length, 1);
    assert.equal(changes[0]?.name, name);
    assert.equal(changes[0]?.runtime, runtime);
  }
});

void test("SFC prop contracts reject ambiguous interfaces, imports, and macro shapes", () => {
  for (const mutation of [
    text.replace('from "./layout-primitive-types.js"', 'from "./other-types.js"'),
    text.replace('from "./layout-primitive-types.js"', 'from ".layout-primitive-types.js"'),
  ]) {
    assert.notEqual(mutation, text);
    assert.throws(() => audit(mutation), /Expected exact imported SFC prop interface/u);
  }
  assert.throws(
    () => audit(text, { ...contract, filename: resolve(directory, "other-types.ts") }),
    /Expected exact imported SFC prop interface/u,
  );
  for (const mutation of [
    `${contract.text}\nexport interface DividerProps {}\n`,
    contract.text.replace("interface DividerProps {", "interface DividerProps extends Extra {"),
    contract.text.replace("export interface DividerProps", "export default interface DividerProps"),
  ])
    assert.throws(
      () => audit(text, { ...contract, text: mutation }),
      /Expected complete exported SFC prop interface/u,
    );
  const computed = text.replace('fg = "gray"', "fg = getColor()");
  assert.throws(() => audit(computed), /Unsupported SFC prop default: getColor\(\)/u);
  for (const mutation of [
    text.replace("titleFg }", "titleFg, ...rest }"),
    text.replace("const { direction", 'const { ["direction"]: direction'),
  ])
    assert.throws(() => audit(mutation), /Expected named prop destructure bindings/u);
  const shadow = text.replace(
    "const { direction",
    "const defineProps = factory;\nconst { direction",
  );
  assert.throws(() => audit(shadow), /Shadowed defineProps macro/u);
  assert.throws(
    () => audit(`<script>export default {};</script>\n${text}`),
    /Expected one nongeneric TypeScript setup block/u,
  );
  for (const constructor of ["Boolean", "String", "Array"]) {
    const imported = text.replace(
      '<script setup lang="ts">',
      `<script setup lang="ts">\nimport { custom as ${constructor} } from "./provider.js";`,
    );
    assert.throws(
      () => audit(imported),
      new RegExp(`Shadowed Vue prop builtin: ${constructor}`, "u"),
    );
  }
});
