import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  beforeConstructorExport,
  constructorExportSource,
  readHistoricalConstructorSource,
} from "../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";

const root = new URL("../../", import.meta.url);
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("the mirror export preserves the entire predecessor producer without changing historical pins", () => {
  const current = readFileSync(new URL(constructorExportSource, root), "utf8");
  const previous = readHistoricalConstructorSource(`../../../../${constructorExportSource}`);
  assert.equal(sha(previous), "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4");
  assert.equal(beforeConstructorExport(constructorExportSource, current), previous);
  assert.equal(beforeConstructorExport(constructorExportSource, previous), previous);
  assert.equal(beforeConstructorExport("unrelated.rs", current), current);
  const changed = current.replace(
    "type $ComponentConstructor = new",
    "type $ComponentConstructor = abstract new",
  );
  assert.notEqual(beforeConstructorExport(constructorExportSource, changed), previous);
});
