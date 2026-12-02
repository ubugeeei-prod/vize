import assert from "node:assert/strict";
import { test } from "node:test";
import { t1WriterPaths, validateT1WriterPaths } from "../differential/deletion-source-catalog.ts";

test("source catalog includes the compiler CLI failure corpus and all conditional source writers", () => {
  assert.equal(t1WriterPaths.length, 6);
  assert(t1WriterPaths.includes("tests/tooling/differential-compiler-cli.test.mjs"));
  assert(t1WriterPaths.includes("tests/differential/typechecker-bundle.ts"));
  assert.deepEqual(validateT1WriterPaths(t1WriterPaths), [...t1WriterPaths]);
});

test("missing or new writer cannot define its own source scope through collected bundles", () => {
  assert.throws(
    () => validateT1WriterPaths(t1WriterPaths.slice(1)),
    /missing source bundle writer/,
  );
  assert.throws(
    () =>
      validateT1WriterPaths([...t1WriterPaths, "tests/tooling/new-product-source-writer.test.ts"]),
    /unreviewed or missing source bundle writer/,
  );
  assert.throws(() => validateT1WriterPaths([...t1WriterPaths, t1WriterPaths[0]]));
});
