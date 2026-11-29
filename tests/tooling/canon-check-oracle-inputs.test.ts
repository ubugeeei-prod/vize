// The upstream authored-error oracle spawns the source-built `vize check`.
// Its declared inputs must follow the crates that command reaches, derived
// here from the check sources and the Cargo manifests, not restated by hand.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, matchesGlob, posix } from "node:path";
import { test } from "node:test";
import { parse as parseToml } from "@iarna/toml";
import { cacheInputs, canonCheckCrates } from "../../tools/config/vite-plus/task-inputs.ts";
import { toolingTestScopes } from "../../tools/config/vite-plus/tooling-test-scopes.ts";
import {
  localImportInputs,
  planToolingTests,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";
import { readRepoFile, root } from "./support/github-workflows.ts";

const oracle = "tests/tooling/canon-upstream-diagnostics.test.ts";
const checkSources = ["crates/vize/src/commands/check.rs", "crates/vize/src/commands/check"];

type Spec = string | { path?: string; workspace?: boolean };
type Manifest = Record<string, unknown>;
const toml = (path: string) => parseToml(readRepoFile(path)) as Manifest;
const workspace = (toml("Cargo.toml").workspace as Manifest).dependencies as Record<string, Spec>;
const workspacePath = (name: string) => {
  const spec = workspace[name];
  return typeof spec === "object" ? spec.path : undefined;
};

function rustFiles(path: string): string[] {
  if (path.endsWith(".rs")) return [path];
  return readdirSync(join(root, path), { withFileTypes: true }).flatMap((entry) =>
    rustFiles(posix.join(path, entry.name)),
  );
}

// Normal and build dependencies, optional ones included: a feature the CLI
// enables today may change, and an unused optional crate costs little.
function dependencyDirectories(directory: string): string[] {
  const manifest = toml(`${directory}/Cargo.toml`);
  const tables = [manifest];
  for (const target of Object.values((manifest.target ?? {}) as Record<string, Manifest>))
    tables.push(target);
  const found: string[] = [];
  for (const table of tables)
    for (const kind of ["dependencies", "build-dependencies"])
      for (const [name, spec] of Object.entries((table[kind] ?? {}) as Record<string, Spec>)) {
        if (typeof spec !== "object") continue;
        const path = spec.path
          ? posix.normalize(posix.join(directory, spec.path))
          : spec.workspace
            ? workspacePath(name)
            : undefined;
        if (path) found.push(path);
      }
  return found;
}

test("the declared crates are exactly the workspace closure of the check command", () => {
  const used = new Set<string>();
  for (const file of checkSources.flatMap(rustFiles))
    for (const [name] of readRepoFile(file).matchAll(/\bvize_\w+/gu))
      if (workspacePath(name)) used.add(name);
  assert.ok(used.has("vize_canon"), "the check command no longer names vize_canon");
  const pending = [...used].map((name) => workspacePath(name) as string);
  const seen = new Set<string>();
  for (let directory = pending.pop(); directory; directory = pending.pop()) {
    if (seen.has(directory)) continue;
    seen.add(directory);
    pending.push(...dependencyDirectories(directory));
  }
  assert.deepEqual([...canonCheckCrates], [...seen].sort());
});

const closure = localImportInputs(oracle);
const scope = toolingTestScopes.find((entry) => entry.tests.some((glob) => glob === oracle));
const declared = (path: string) =>
  cacheInputs[scope?.input ?? "tooling"].some((glob) => matchesGlob(path, glob));

test("the oracle's import closure is complete, so its declared inputs decide", () => {
  assert.equal(scope?.input, "toolingCanonCheckOracle");
  assert.equal(closure.complete, true);
});

test("virtual TS generation and every crate the check command reaches are declared", () => {
  for (const file of [
    "crates/vize_canon/src/virtual_ts/scope/component_events/listener_contract.rs",
    "crates/vize/src/commands/check/runner.rs",
    "crates/vize/src/main.rs",
    "crates/vize/Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    ".cargo/config.toml",
    "tests/package.json",
    "tools/support/compat/github/source-cli-artifact.ts",
    ...canonCheckCrates.map((directory) => `${directory}/src/lib.rs`),
    ...canonCheckCrates.map((directory) => `${directory}/Cargo.toml`),
  ])
    assert.equal(declared(file), true, file);
  for (const file of [
    "crates/vize_glyph/src/lib.rs",
    "crates/vize_patina/src/lib.rs",
    "crates/vize_maestro/src/lib.rs",
    "crates/vize_musea/src/lib.rs",
    "crates/vize_vitrine/src/lib.rs",
    "crates/vize/tests/cli.rs",
  ])
    assert.equal(declared(file), false, file);
});

// Selection is monotone in the changed paths: one plan per side suffices.
test("the PR planner selects the oracle for canon changes and skips unrelated crates", () => {
  const selects = (paths: string[]) => planToolingTests(paths).tests.includes(oracle);
  assert.equal(
    selects(["crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs"]),
    true,
  );
  assert.equal(
    selects([
      "crates/vize_glyph/src/lib.rs",
      "crates/vize_patina/src/lib.rs",
      "crates/vize_maestro/src/lib.rs",
      "crates/vize/tests/cli.rs",
      "docs/content/guide/index.md",
      "npm/ui/src/index.ts",
    ]),
    false,
  );
});
