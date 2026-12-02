import assert from "node:assert/strict";
import { test } from "node:test";
import {
  t1WriterPaths,
  t1WriterCallsite,
  validateT1WriterPaths,
} from "../differential/deletion-source-catalog.ts";

test("source catalog includes the compiler CLI failure corpus and all conditional source writers", () => {
  assert.equal(t1WriterPaths.length, 6);
  assert(t1WriterPaths.includes("tests/tooling/differential-compiler-cli.test.mjs"));
  assert(t1WriterPaths.includes("tests/differential/typechecker-bundle.ts"));
  assert.deepEqual(validateT1WriterPaths(t1WriterPaths), [...t1WriterPaths]);
});

test("additional calls inside an existing writer file cannot retain the old pack catalog", () => {
  const source = 'import { writeBundleEntry } from "./bundle.ts";\nwriteBundleEntry(options);\n';
  assert.deepEqual(t1WriterCallsite(source), { line: 2, column: 1 });
  assert.throws(
    () => t1WriterCallsite(source + "writeBundleEntry(otherPack);\n"),
    /unreviewed writer/,
  );
  assert.throws(
    () =>
      t1WriterCallsite(
        source.replace(
          "writeBundleEntry(options)",
          "const alias = writeBundleEntry; alias(options)",
        ),
      ),
    /unreviewed writer/,
  );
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
