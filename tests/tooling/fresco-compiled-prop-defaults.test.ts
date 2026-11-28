import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { sfcComponentPropDefaults } from "../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";

const directory = resolve(import.meta.dirname, "../../npm/fresco/src/components");
const filename = resolve(directory, "FrescoFrameBuffer.vue");
const text = readFileSync(filename, "utf8");
const contract = {
  filename: resolve(directory, "frame-buffer-types.ts"),
  text: readFileSync(resolve(directory, "frame-buffer-types.ts"), "utf8"),
};
const protocol = {
  filename: resolve(directory, "../protocol.ts"),
  text: readFileSync(resolve(directory, "../protocol.ts"), "utf8"),
};
const audit = (component = text, props = contract, dependencies = [protocol]) =>
  sfcComponentPropDefaults(filename, component, "FrameBufferProps", props, dependencies);

void test("standalone typed props bind all nine defaults to the actual compiler dependency graph", () => {
  const records = audit();
  assert.equal(records.length, 9);
  for (const record of records) assert.equal(record.documented, record.runtime, record.name);
  for (const name of ["style", "fg", "bg", "border"])
    assert.equal(records.find((record) => record.name === name)?.runtime, "undefined");
  for (const name of ["bold", "dim", "italic", "underline", "inverse"])
    assert.equal(records.find((record) => record.name === name)?.runtime, "false");
});

void test("Vue imported-type mutations change emitted casting without retaining a cached type scope", () => {
  const changed = protocol.text.replace(
    'export type FrescoBorderStyle = "none" | "single" | "double" | "rounded" | "heavy" | "dashed";',
    "export type FrescoBorderStyle = boolean;",
  );
  assert.notEqual(changed, protocol.text);
  assert.deepEqual(
    audit(text, contract, [{ ...protocol, text: changed }]).filter(
      ({ documented, runtime }) => documented !== runtime,
    ),
    [{ name: "border", documented: "undefined", runtime: "false" }],
  );
  assert.ok(audit().every(({ documented, runtime }) => documented === runtime));
});

void test("compiled props require every exact supplied dependency and refuse unused or duplicate sources", () => {
  assert.throws(() => audit(text, contract, []), /Missing supplied SFC type dependency/u);
  assert.throws(
    () =>
      audit(text, contract, [{ ...protocol, filename: resolve(directory, "other-protocol.ts") }]),
    /Missing supplied SFC type dependency/u,
  );
  assert.throws(() => audit(text, contract, [protocol, protocol]), /Duplicate SFC type source/u);
  assert.throws(
    () =>
      audit(text, contract, [protocol, { filename: resolve(directory, "unused.ts"), text: "" }]),
    /Every supplied SFC type source must be an actual compiler dependency/u,
  );
});

void test("standalone macro admission refuses wrapped, nested, runtime, or ambiguous contracts", () => {
  for (const call of [
    'withDefaults(defineProps<FrameBufferProps>(), { fg: "red" })',
    "function nested() { defineProps<FrameBufferProps>(); }",
    "defineProps({ fg: String })",
  ]) {
    const changed = text.replace("defineProps<FrameBufferProps>()", call);
    assert.notEqual(changed, text);
    assert.throws(() => audit(changed), /Expected a direct typed prop binding/u);
  }
  const inherited = contract.text.replace(
    "interface FrameBufferProps {",
    "interface FrameBufferProps extends Extra {",
  );
  assert.notEqual(inherited, contract.text);
  assert.throws(
    () => audit(text, { ...contract, text: inherited }),
    /Expected complete exported SFC prop interface/u,
  );
});

void test("indirect type imports, aliases, merged declarations, and reexports cannot hide missing sources", () => {
  for (const replacement of [
    'export type FrescoBorderStyle = import("./missing-protocol.js").Missing;',
    'import Missing = require("./missing-protocol.js"); export type FrescoBorderStyle = Missing;',
    "declare namespace Missing { type Value = string; } export type FrescoBorderStyle = Missing.Value;",
  ]) {
    const changed = protocol.text.replace(
      'export type FrescoBorderStyle = "none" | "single" | "double" | "rounded" | "heavy" | "dashed";',
      replacement,
    );
    assert.notEqual(changed, protocol.text);
    assert.throws(
      () => audit(text, contract, [{ ...protocol, text: changed }]),
      /Indirect or namespace SFC type sources are unsupported/u,
    );
  }
  const aliased = contract.text.replace("FrescoBorderStyle,", "FrescoBorderStyle as Other,");
  assert.notEqual(aliased, contract.text);
  assert.throws(() => audit(text, { ...contract, text: aliased }), /Aliased SFC type evidence/u);
  for (const changed of [
    protocol.text.replace("export type FrescoBorderStyle", "type FrescoBorderStyle"),
    `${protocol.text}\nexport type FrescoBorderStyle = string;\n`,
  ]) {
    assert.notEqual(changed, protocol.text);
    assert.throws(
      () => audit(text, contract, [{ ...protocol, text: changed }]),
      /Expected one exported SFC dependency type/u,
    );
  }
  assert.throws(
    () =>
      audit(text, contract, [
        { ...protocol, text: `${protocol.text}\nexport * from "./missing.js";\n` },
      ]),
    /Reexported SFC type evidence is unsupported/u,
  );
});

void test("ignored compiler evidence and unrecognized emitted union constructors fail closed", () => {
  for (const [component, props, dependencies] of [
    [text.replace("defineProps", "/* @vue-ignore */ defineProps"), contract, [protocol]],
    [text, { ...contract, text: `/* @vue-ignore */\n${contract.text}` }, [protocol]],
    [text, contract, [{ ...protocol, text: `/* @vue-ignore */\n${protocol.text}` }]],
  ] as const)
    assert.throws(() => audit(component, props, [...dependencies]), /Ignored Vue type evidence/u);
  const mixed = protocol.text.replace(
    'export type FrescoBorderStyle = "none" | "single" | "double" | "rounded" | "heavy" | "dashed";',
    'export type FrescoBorderStyle = "single" | boolean;',
  );
  assert.notEqual(mixed, protocol.text);
  assert.throws(
    () => audit(text, contract, [{ ...protocol, text: mixed }]),
    /unsupported emitted Vue prop constructor/u,
  );
});

void test("standalone default tags remain independently checked against emitted constructors", () => {
  const missing = contract.text.replace("@default undefined", "default undefined");
  assert.notEqual(missing, contract.text);
  assert.deepEqual(
    audit(text, { ...contract, text: missing }).filter(
      ({ documented, runtime }) => documented !== runtime,
    ),
    [{ name: "style", documented: null, runtime: "undefined" }],
  );
});
