import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  beforeExtraFallthroughKeys,
  beforeExtraFallthroughKeysIn,
} from "../../tools/support/compat/content-mapper/extra-fallthrough-keys-transition.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const record = JSON.parse(read("tests/_fixtures/tooling/extra-fallthrough-keys.json")) as {
  files: { path: string; before: { sha256: string } }[];
};

test("every SDK entry and the batch preamble export the same $ExtraFallthroughKeys walk", () => {
  const canonical = read(
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  );
  assert.equal(canonical.split("export type $ExtraFallthroughKeys<C> =").length, 2);
  for (const entry of [
    "npm/cli/virtual-ts.d.ts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.cts",
  ]) {
    const sdk = read(entry);
    assert.equal(sdk.split("export type $ExtraFallthroughKeys<C> =").length, 2, entry);
  }
});

test("the recorded transition removes exactly the added walk from every recorded source", () => {
  for (const file of record.files) {
    const current = read(file.path);
    const previous = beforeExtraFallthroughKeys(file.path, current);
    assert.notEqual(previous, current, file.path);
    assert.equal(previous.includes("$ExtraFallthroughKeys"), false, file.path);
    assert.equal(beforeExtraFallthroughKeys(file.path, previous), previous);
  }
  assert.equal(beforeExtraFallthroughKeysIn("unrelated"), "unrelated");
});
