import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";

import { freezeBuild, prepareBuild } from "./custody.ts";

const helper = "npm/ui/scripts/source-quality/lint-sfc.ts";
function fixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(tmpdir(), "patina-build-custody-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = [
    "Cargo.lock",
    "pnpm-lock.yaml",
    "crates/vize_vitrine/src/lib.rs",
    "crates/vize_glyph/src/lib.rs",
    "npm/native/index.js",
    "npm/native/index.d.ts",
    helper,
  ];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "original\n");
  }
  fs.writeFileSync(path.join(root, ".gitignore"), "*.node\n");
  execFileSync("git", ["init", "--quiet", root]);
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "test: seed custody fixture",
    ],
    { cwd: root },
  );
  const evidenceRoot = fs.mkdtempSync(path.join(tmpdir(), "patina-custody-evidence-"));
  t.after(() => fs.rmSync(evidenceRoot, { recursive: true, force: true }));
  const output = path.join(evidenceRoot, "evidence");
  prepareBuild(root, output);
  fs.writeFileSync(path.join(root, "npm/native/index.js"), "generated JS\n");
  fs.writeFileSync(path.join(root, "npm/native/index.d.ts"), "generated declarations\n");
  // Opaque bytes exercise custody only; this is never a native build or perf result.
  fs.writeFileSync(path.join(root, "npm/native/fixture.node"), "native image fixture");
  return { root, output };
}

test("normal generated outputs stay frozen while the two exact UI helper variants run", (t) => {
  const { root, output } = fixture(t);
  const build = freezeBuild(root, output, helper);
  const original = fs.readFileSync(path.join(root, helper));
  build.assertFrozen(original);
  const alternate = Buffer.from("the exact original baseline helper\n");
  fs.writeFileSync(path.join(root, helper), alternate);
  build.assertFrozen(alternate);
  assert.throws(() => build.assertFrozen(original), /exact selected helper/);
  for (const file of [
    "original-index.js",
    "generated-index.js",
    "original-index.d.ts",
    "generated-index.d.ts",
    "generated-source.diff",
    "prebuild-source.json",
    "postbuild-source.json",
  ])
    assert.ok(fs.statSync(path.join(output, file)).size > 0, file);
});

test("authored source changes during the build are refused", (t) => {
  const { root, output } = fixture(t);
  fs.writeFileSync(path.join(root, "crates/vize_vitrine/src/lib.rs"), "changed Rust source\n");
  assert.throws(() => freezeBuild(root, output, helper), /authored source changed/);
});

test("post-build binary, generated wrapper, lock and Rust changes cannot enter measurements", (t) => {
  const { root, output } = fixture(t);
  const build = freezeBuild(root, output, helper);
  const selected = fs.readFileSync(path.join(root, helper));
  for (const file of [
    "npm/native/fixture.node",
    "npm/native/index.js",
    "npm/native/index.d.ts",
    "Cargo.lock",
    "crates/vize_vitrine/src/lib.rs",
  ]) {
    const target = path.join(root, file);
    const original = fs.readFileSync(target);
    fs.writeFileSync(target, "a changed measurement input\n");
    assert.throws(() => build.assertFrozen(selected), file);
    fs.writeFileSync(target, original);
    build.assertFrozen(selected);
  }
});
