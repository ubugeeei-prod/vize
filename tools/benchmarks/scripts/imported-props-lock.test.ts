import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertForkSources, assertLockDelta } from "./imported-props-lock.ts";

const head = fs.readFileSync(new URL("../../../Cargo.lock", import.meta.url), "utf8");
const source = 'source = "registry+https://github.com/rust-lang/crates.io-index"\n';
const checksum = 'checksum = "22e18b0f0062d30d4230b2e85ff77fdfe4326feb054b9783a3460d8435c8ab91"\n';
const base = head.replace(
  'name = "rayon-core"\nversion = "1.13.0"\n',
  'name = "rayon-core"\nversion = "1.13.0"\n' + source + checksum,
);

test("dependency audit permits identical locks or only the verified source replacement", () => {
  assert.equal(assertLockDelta(base, base), "identical");
  assert.equal(assertLockDelta(base, head), "rayon-source");
  assertForkSources(fileURLToPath(new URL("../../../", import.meta.url)));
});

test("dependency audit rejects version, package, edge and unrelated-source changes", () => {
  for (const changed of [
    head.replace('version = "1.13.0"', 'version = "1.14.0"'),
    head.replace('name = "rayon-core"', 'name = "other-core"'),
    head.replace(' "crossbeam-deque",\n "crossbeam-utils",', ' "crossbeam-deque",'),
    head.replace(
      "registry+https://github.com/rust-lang/crates.io-index",
      "registry+https://example.invalid",
    ),
    head + '\n[[package]]\nname = "extra"\nversion = "1.0.0"\n',
  ]) {
    assert.notEqual(changed, head, "the negative control must alter real bytes");
    assert.throws(() => assertLockDelta(base, changed));
  }
});
