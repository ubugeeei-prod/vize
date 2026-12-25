// Tooling selection follows what a test reads, not what shared data names.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import test from "node:test";
import { cacheInputs } from "../../.x/config/vite-plus/task-inputs.ts";
import { toolingTestScopes } from "../../.x/config/vite-plus/tooling-test-scopes.ts";
import {
  memberReferences,
  planToolingTests,
  readsProse,
  SHARED_HELPER_IMPORTERS,
} from "../../.x/support/compat/github/plan-tooling-tests.mjs";

const source = [
  `const glob = ".x/**";`,
  `const top = "crates";`,
  `const nested = ".x/support/release";`,
  `const exact = ".x/support/release/manifest.ts";`,
].join("\n");
const refs = (member: string, importers = 1) =>
  (memberReferences(member, source, importers) as string[]).toSorted();

test("third-party sources never select their importers", () => {
  assert.deepEqual(refs("cli/npm/vize/node_modules/typescript/lib/typescript.js"), []);
  assert.deepEqual(refs("tests/node_modules/yaml/dist/index.js", 50), []);
});

test("task configuration modules select only by exact file names", () => {
  assert.deepEqual(refs(".x/config/vite-plus/task-inputs.ts"), [".x/support/release/manifest.ts"]);
});

test("shared helpers drop globs and top-level names; narrow modules keep every reference", () => {
  assert.deepEqual(refs("tests/tooling/support/shared.ts", SHARED_HELPER_IMPORTERS + 1), [
    ".x/support/release",
    ".x/support/release/manifest.ts",
  ]);
  assert.deepEqual(refs("tests/tooling/support/narrow.ts", SHARED_HELPER_IMPORTERS), [
    ".x/**",
    ".x/support/release",
    ".x/support/release/manifest.ts",
    "crates",
  ]);
});

const scope = (test: string) =>
  toolingTestScopes.find((entry) => entry.tests.some((glob) => matchesGlob(test, glob)));

test("audited release contracts keep crate manifests but not Rust sources as inputs", () => {
  const contract = scope("tests/tooling/release/release-workflow.test.ts");
  assert.equal(contract?.input, "toolingReleaseSurfaces");
  const inputs = cacheInputs.toolingReleaseSurfaces;
  const matches = (path: string) => inputs.some((glob) => matchesGlob(path, glob));
  assert.equal(matches("typechecker/typechecker/src/lib.rs"), false);
  assert.equal(matches("next/l2/src/lib.rs"), false);
  assert.equal(matches("docs/content/guide/index.md"), false);
  for (const path of ["cli/vize/Cargo.toml", "Cargo.lock", ".github/workflows/release.yml"])
    assert.equal(matches(path), true, path);
  // Release tests that execute the source CLI or native addon keep product sources.
  assert.equal(scope("tests/tooling/release/computed-event-release.test.ts")?.input, "tooling");
});

test("nightly Full qualification (merge tier) still runs every release contract", () => {
  const merge = planToolingTests(["typechecker/typechecker/src/lib.rs"], { tier: "merge" })
    .tests as string[];
  const all = planToolingTests([], { tier: "merge" }).tests as string[];
  assert.deepEqual(merge, all);
  assert.ok(merge.some((file) => file.startsWith("tests/tooling/release/")));
});

test("native package probes name the files that select their owning test", () => {
  for (const [owner, program] of [
    ["native-loader.test.ts", "reject-stale.cjs"],
    ["native-loader-errors.test.ts", "reject-missing.cjs"],
    ["native-loader-failures.test.ts", "reject-dlopen.cjs"],
  ]) {
    const source = readFileSync(new URL(owner, import.meta.url), "utf8");
    const references = memberReferences("tests/tooling/" + owner, source, 1);
    assert.ok(readsProse("tests/tooling/programs/native/" + program, [references]), owner);
  }
});
