// Canon contracts and the upstream authored-error oracle spawn the source-built
// `vize check`. Their declared inputs must follow the crates that command
// reaches, derived here from the check sources and the Cargo manifests.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob, posix } from "node:path";
import { test } from "node:test";
import { parse as parseToml } from "@iarna/toml";
import { cacheInputs, canonCheckCrates } from "../../tools/config/vite-plus/task-inputs.ts";
import {
  mergeOnlyToolingTests,
  toolingTestScopes,
} from "../../tools/config/vite-plus/tooling-test-scopes.ts";
import {
  localImportInputs,
  planToolingTests,
  toolingTestFiles,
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

// Every PR-tier canon contract that reaches the source CLI launcher.
const launcher = "tests/tooling/support/lsp/launch.ts";
const merge = new Set<string>(mergeOnlyToolingTests);
const cliContracts = toolingTestFiles(root).filter(
  (file: string) =>
    file.startsWith("tests/tooling/canon-") &&
    !merge.has(file) &&
    localImportInputs(file, root, new Set(), false, true).files.includes(launcher),
);
const scopeOf = (file: string) =>
  toolingTestScopes.find((entry) => entry.tests.some((glob) => matchesGlob(file, glob)))?.input;
const declares = (input: keyof typeof cacheInputs, path: string) =>
  cacheInputs[input].some((glob) => matchesGlob(path, glob));

test("every canon contract that spawns the CLI is scoped with a complete closure", () => {
  assert.ok(cliContracts.includes(oracle));
  assert.equal(cliContracts.length, 12);
  for (const file of cliContracts) {
    assert.equal(scopeOf(file), "toolingCanonCheckOracle", file);
    const writes = toolingTestScopes.find((entry) => entry.input === scopeOf(file));
    assert.equal(writes && "writesSources" in writes && writes.writesSources, true, file);
    assert.equal(localImportInputs(file, root, new Set(), false, true).complete, true, file);
  }
});

const checkPaths = [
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
];
const unrelatedCrates = [
  "crates/vize_glyph/src/lib.rs",
  "crates/vize_patina/src/lib.rs",
  "crates/vize_maestro/src/lib.rs",
  "crates/vize_musea/src/lib.rs",
  "crates/vize_vitrine/src/lib.rs",
  "crates/vize/tests/cli.rs",
];

test("both check scopes declare every crate the check command reaches", () => {
  for (const input of ["toolingCanonCheckOracle", "toolingExperimentalRouter"] as const) {
    for (const file of checkPaths) assert.equal(declares(input, file), true, `${input}: ${file}`);
    for (const file of unrelatedCrates)
      assert.equal(declares(input, file), false, `${input}: ${file}`);
  }
});

// Selection is monotone in the changed paths: one plan per side suffices.
test("the PR planner selects the canon contracts for canon changes only", () => {
  const selected = (paths: string[]) =>
    planToolingTests(paths).tests.filter((file: string) => cliContracts.includes(file));
  assert.deepEqual(
    selected(["crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs"]),
    cliContracts,
  );
  assert.deepEqual(
    selected([...unrelatedCrates, "docs/content/guide/index.md", "npm/ui/src/index.ts"]),
    [],
  );
});

test("SFC text opens no `writesSources` closure; a missing loadable module still does", () => {
  const directory = mkdtempSync(join(tmpdir(), "vize-canon-check-closure-"));
  try {
    mkdirSync(join(directory, "tests/tooling"), { recursive: true });
    const write = (source: string, writesSources = true) => {
      writeFileSync(join(directory, "tests/tooling/subject.test.ts"), source);
      return localImportInputs(
        "tests/tooling/subject.test.ts",
        directory,
        new Set(),
        false,
        writesSources,
      );
    };
    const sfc = [
      'const app = `<script setup lang="ts">',
      "import Root from './Root.vue';",
      "import { exactType } from '../shared';",
      "</script>`;",
    ].join("\n");
    assert.deepEqual(write(sfc), { files: ["tests/tooling/subject.test.ts"], complete: true });
    // Every other scope keeps the conservative reading.
    assert.equal(write(sfc, false).complete, false);
    for (const generated of ["./generated.mjs", "./generated.ts"])
      assert.equal(write(`${sfc}\nimport ${JSON.stringify(generated)};\n`).complete, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
