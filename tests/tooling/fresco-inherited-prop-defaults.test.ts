import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { componentPropDocumentationMetadata } from "../../npm/ui/scripts/reference-docs/component-prop-metadata.ts";
import { sfcComponentPropDefaults } from "../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";

const directory = resolve(import.meta.dirname, "../../npm/fresco/src/components");
const filename = resolve(directory, "FrescoMarkdown.vue");
const text = readFileSync(filename, "utf8");
const contract = {
  filename: resolve(directory, "markdown-types.ts"),
  text: readFileSync(resolve(directory, "markdown-types.ts"), "utf8"),
};
const audit = (source = contract.text) =>
  sfcComponentPropDefaults(filename, text, "MarkdownProps", { ...contract, text: source });
const metadata = (source = contract.text) =>
  componentPropDocumentationMetadata("Markdown", contract.filename, source, audit(source));

void test("local inherited props retain all seven original typed members and six optional defaults", () => {
  const records = audit();
  assert.deepEqual(
    records.map(({ name }) => name),
    ["headingFg", "linkFg", "quoteFg", "codeFg", "providers", "renderer"],
  );
  for (const record of records)
    assert.deepEqual(record, { name: record.name, documented: "undefined", runtime: "undefined" });
  const props = metadata().props;
  assert.equal(props.length, 7);
  assert.equal(
    props.find(({ name }) => name === "headingFg")?.description,
    "Foreground color used for headings.",
  );
  assert.equal(
    props.find(({ name }) => name === "providers")?.type,
    "readonly MarkdownBlockProvider[]",
  );
  assert.equal(props.find(({ name }) => name === "source")?.optional, false);
  assert.equal(props.find(({ name }) => name === "renderer")?.default, "undefined");
});

void test("inherited comments and emitted Boolean casting cannot drift independently", () => {
  const missing = contract.text.replace("@default undefined", "default undefined");
  assert.notEqual(missing, contract.text);
  assert.deepEqual(
    audit(missing).filter(({ documented, runtime }) => documented !== runtime),
    [{ name: "headingFg", documented: null, runtime: "undefined" }],
  );
  assert.throws(
    () => metadata(missing),
    /Markdown.headingFg: unambiguous default documentation required/u,
  );
  const changed = contract.text.replace("headingFg?: string", "headingFg?: boolean");
  assert.notEqual(changed, contract.text);
  assert.deepEqual(
    audit(changed).filter(({ documented, runtime }) => documented !== runtime),
    [{ name: "headingFg", documented: "undefined", runtime: "false" }],
  );
  assert.throws(() => metadata(changed), /Markdown.headingFg: stale default documentation/u);
  assert.ok(audit().every(({ documented, runtime }) => documented === runtime));
});

void test("missing, imported, private, or merged bases do not become a partial public contract", () => {
  for (const changed of [
    contract.text.replace("interface MarkdownRenderOptions {", "interface OtherOptions {"),
    contract.text.replace(
      "export interface MarkdownRenderOptions {",
      "interface MarkdownRenderOptions {",
    ),
    `${contract.text}\nexport interface MarkdownRenderOptions {}\n`,
    contract.text.replace("extends MarkdownRenderOptions", "extends ImportedOptions"),
  ]) {
    assert.notEqual(changed, contract.text);
    assert.throws(() => audit(changed), /Expected complete exported SFC prop interface/u);
    assert.throws(() => metadata(changed), /Expected complete exported SFC prop interface/u);
  }
});

void test("generic, multiple, chained, and cyclic inheritance is refused rather than flattened partially", () => {
  for (const changed of [
    contract.text.replace("extends MarkdownRenderOptions", "extends MarkdownRenderOptions<string>"),
    contract.text.replace("extends MarkdownRenderOptions", "extends MarkdownRenderOptions, Other"),
    contract.text.replace("extends MarkdownRenderOptions", "extends MarkdownProps"),
    contract.text.replace(
      "interface MarkdownRenderOptions {",
      "interface MarkdownRenderOptions<T> {",
    ),
    contract.text.replace(
      "interface MarkdownRenderOptions {",
      "interface MarkdownRenderOptions extends MarkdownProps {",
    ),
  ]) {
    assert.notEqual(changed, contract.text);
    assert.throws(
      () => audit(changed),
      /Expected (?:one nongeneric|a complete unchained) local prop base/u,
    );
    assert.throws(
      () => metadata(changed),
      /Expected (?:one nongeneric|a complete unchained) local prop base/u,
    );
  }
});

void test("duplicate, overridden, and method-shaped inherited fields cannot replace source ownership", () => {
  for (const [insertion, error] of [
    ["headingFg?: string;", /Duplicate or overridden prop member/u],
    ["source: string;", /Duplicate or overridden prop member/u],
    ["method(): string;", /Expected named typed prop member/u],
  ] as const) {
    const changed = contract.text.replace(
      "interface MarkdownProps extends MarkdownRenderOptions {",
      `interface MarkdownProps extends MarkdownRenderOptions {\n  ${insertion}`,
    );
    assert.notEqual(changed, contract.text);
    assert.throws(() => audit(changed), error);
    assert.throws(() => metadata(changed), error);
  }
});
