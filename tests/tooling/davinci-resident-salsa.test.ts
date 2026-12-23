// P5-4a: salsa belongs to the resident tier only (charter #10 and #39).
//
// The one-shot CLI (`vize build`, `fmt`, `lint`) stays on the fused non-salsa
// pipeline. These checks keep it that way: no workspace crate outside the
// resident tier may name `salsa` (proven to fail on an injected edge), salsa is
// pinned exactly with its `rayon` default off, and the `vize` binary's build
// graph without default features contains neither salsa nor the resident crate.
// The shipped `vize` keeps the default features, so its library must not name
// the server crate either: only executables that name it link it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse as parseToml } from "@iarna/toml";

import {
  type Metadata,
  dependency,
  metadata,
  readRepoFile,
  repoRoot,
  workspacePackage,
} from "./support/davinci-stage-dependencies.ts";
import { maskRustSource } from "./davinci-storage-rust-syntax.ts";

/** The crates allowed to depend on salsa: the resident tier. */
const residentTier = new Set(["vize_incremental"]);

/** Workspace packages that name `salsa` in any dependency kind, sorted. */
function salsaDependents(graph: Metadata): string[] {
  return graph.packages
    .filter((pkg) => pkg.dependencies.some((dep) => dep.name === "salsa"))
    .map((pkg) => pkg.name)
    .sort();
}

/** The dependents that are not resident-tier crates: must be empty. */
function outsideResidentTier(graph: Metadata): string[] {
  return salsaDependents(graph).filter((name) => !residentTier.has(name));
}

test("only the resident tier depends on salsa", () => {
  assert.deepEqual(salsaDependents(metadata), ["vize_incremental"]);
  assert.deepEqual(outsideResidentTier(metadata), []);
});

test("the salsa check fails on an injected edge in vize_atelier_sfc", () => {
  const injected = structuredClone(metadata);
  workspacePackage(injected, "vize_atelier_sfc").dependencies.push({
    name: "salsa",
    features: [],
    rename: null,
    kind: null,
    optional: false,
    req: "=0.28.5",
  });
  assert.deepEqual(outsideResidentTier(injected), ["vize_atelier_sfc"]);
});

test("salsa is pinned exactly with rayon off, also in the published resident crate", () => {
  const manifest = parseToml(readRepoFile("Cargo.toml")) as {
    workspace: { dependencies: Record<string, Record<string, unknown>> };
  };
  const salsa = manifest.workspace.dependencies.salsa;
  assert.deepEqual(salsa, {
    version: "=0.28.5",
    "default-features": false,
    features: ["macros", "inventory"],
  });
  assert.equal(dependency(metadata, "vize_incremental", "salsa", null).req, "=0.28.5");
  // vize_maestro is published to crates.io and depends on the resident tier.
  assert.equal(workspacePackage(metadata, "vize_incremental").publish, null);
});

test("the one-shot vize binary has no salsa in its build graph", () => {
  const result = spawnSync(
    "cargo",
    [
      "tree",
      "--locked",
      "-p",
      "vize",
      "--no-default-features",
      "--edges",
      "normal,build",
      "--prefix",
      "none",
      "--format",
      "{p}",
    ],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(result.status, 0, result.stderr);
  const packages = new Set(
    result.stdout
      .split("\n")
      .map((line) => line.split(" ")[0])
      .filter((name) => name !== ""),
  );
  // Scope proof: the tree is the real graph (the binary and its compiler
  // stack), not an empty or failed listing.
  for (const name of ["vize", "vize_atelier_sfc", "vize_l1_to_l2"]) {
    assert.ok(packages.has(name), `cargo tree must list ${name}`);
  }
  assert.deepEqual(
    [...packages].filter((name) => name.startsWith("salsa") || residentTier.has(name)),
    [],
  );
});

/** Rust sources below `dir` that name the server crate, repo-relative and sorted. */
function sourcesNamingServer(dir: string): string[] {
  return fs
    .readdirSync(path.join(repoRoot, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".rs"))
    .map((name) => `${dir}/${name.replaceAll(path.sep, "/")}`)
    .filter((name) => /\bvize_maestro\b/.test(readRepoFile(name)))
    .sort();
}

/** Whether shipped code in `source` names the adapter macro, other than to define it. */
function usesAdapter(source: string): boolean {
  return /(?<!\bmacro_rules\s*!\s*)\bmaestro_language_server\b/.test(maskRustSource(source));
}

test("only the adapter macro names the language server crate in the vize package", () => {
  assert.deepEqual(sourcesNamingServer("crates/vize/src"), [
    "crates/vize/src/cli/language_server.rs",
  ]);
  // The macro links the crate wherever shipped code uses it: only `vize-lsp`.
  const users = fs
    .readdirSync(path.join(repoRoot, "crates/vize/src"), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".rs"))
    .map((name) => name.replaceAll(path.sep, "/"))
    .filter((name) => usesAdapter(readRepoFile(`crates/vize/src/${name}`)))
    .sort();
  assert.deepEqual(users, ["bin/vize-lsp.rs"]);
});

test("the adapter check sees every shipped invocation and no test-only one", () => {
  for (const invocation of [
    "crate::maestro_language_server!(Injected);",
    "crate::maestro_language_server! { Injected }",
    "crate::maestro_language_server ! [Injected];",
    "use crate::maestro_language_server as adapter;\nadapter!(Injected);",
  ]) {
    assert.equal(usesAdapter(`#[cfg(feature = "maestro")]\n${invocation}\n`), true, invocation);
    assert.equal(usesAdapter(`#[cfg(test)]\nmod tests {\n${invocation}\n}\n`), false, invocation);
  }
  const lsp = readRepoFile("crates/vize/src/commands/lsp.rs");
  assert.equal(usesAdapter(`crate::maestro_language_server! { Injected }\n${lsp}`), true);
  assert.equal(usesAdapter("macro_rules! maestro_language_server { () => {}; }"), false);
});
