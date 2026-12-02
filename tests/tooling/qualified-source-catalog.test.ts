import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  enumerateT1WriterPaths,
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

test("writer discovery cannot omit a newly tracked source extension", (t) => {
  const root = mkdtempSync(join(tmpdir(), "vize-writer-catalog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  git("init", "--quiet");
  for (const file of t1WriterPaths) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "writeBundleEntry(originalPack);\n");
  }
  git("add", ".");
  assert.deepEqual(enumerateT1WriterPaths(root), [...t1WriterPaths]);
  for (const extension of ["mts", "cts", "tsx", "jsx", "cjs", "rs"]) {
    const file = `tests/tooling/unreviewed-writer.${extension}`;
    writeFileSync(join(root, file), "writeBundleEntry(unreviewedPack);\n");
    git("add", file);
    assert.throws(() => enumerateT1WriterPaths(root), /unreviewed or missing source bundle writer/);
    git("rm", "--force", file);
  }
  const outside = "outside-cone/unreviewed-writer.mts";
  mkdirSync(dirname(join(root, outside)), { recursive: true });
  writeFileSync(join(root, outside), "writeBundleEntry(unreviewedPack);\n");
  git("add", outside);
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  git("sparse-checkout", "set", "--cone", "tests");
  assert.equal(existsSync(join(root, outside)), false, "writer is outside the working cone");
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  assert.throws(() => enumerateT1WriterPaths(root), /unreviewed or missing source bundle writer/);
});
