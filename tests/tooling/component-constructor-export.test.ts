import assert from "node:assert/strict";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  beforeNamedComponent,
  namedComponentSource,
} from "../../tools/support/compat/content-mapper/named-component-transition.ts";
import {
  beforeConstructorExport,
  constructorExportSource,
  readHistoricalConstructorSource,
} from "../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";

const root = new URL("../../", import.meta.url);
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("the complete named-component source and helper restore the original export producer", () => {
  const current = readFileSync(recordedSource(namedComponentSource), "utf8");
  const frozen = readFileSync(
    new URL(`tests/_fixtures/byte-custody/${namedComponentSource}`, root),
    "utf8",
  );
  assert.equal(sha(frozen), "2312f07fb9aad9a1882414dab249e73fd469f28c956a7a15e6aa2cb9f7c9fd04");
  assert.equal(beforeNamedComponent(namedComponentSource, current), frozen);
  assert.equal(beforeNamedComponent(namedComponentSource, frozen), frozen);
  const modified = `${current}\n`;
  assert.notEqual(beforeNamedComponent(namedComponentSource, modified), frozen);
});

test("the mirror export preserves the entire predecessor producer without changing historical pins", () => {
  const current = readFileSync(recordedSource(constructorExportSource), "utf8");
  const previous = readHistoricalConstructorSource(`../../../../${constructorExportSource}`);
  assert.equal(sha(previous), "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4");
  assert.equal(beforeConstructorExport(constructorExportSource, current), previous);
  assert.equal(beforeConstructorExport(constructorExportSource, previous), previous);
  assert.equal(beforeConstructorExport("unrelated.rs", current), current);
  const changed = current.replace("type $Ctor = new", "type $Ctor = abstract new");
  assert.notEqual(beforeConstructorExport(constructorExportSource, changed), previous);
});
