import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  BASE,
  HEAD,
  ROOT,
  EVIDENCE,
  clean,
  git,
  record,
  readJson,
  save,
  sha,
  captured,
} from "./common.ts";

const custody = readJson(path.join(ROOT, ".qualification/root-correctness/source-custody.json"));
record(custody);
assert.equal(custody.base, BASE);
const manifest = readJson(path.join(ROOT, ".qualification/root-correctness/manifest.json"));
record(manifest);
assert.equal(manifest.base, BASE);
assert.equal(manifest.head, HEAD);
assert.ok(Array.isArray(manifest.files));
assert.equal(manifest.files.length, 21);
const manifestPaths: string[] = [];
for (const row of manifest.files) {
  record(row);
  assert.ok(typeof row.path === "string" && typeof row.sha256 === "string");
  assert.ok(typeof row.bytes === "number" && Number.isSafeInteger(row.bytes) && row.bytes > 0);
  assert.equal(fs.statSync(path.join(ROOT, row.path)).size, row.bytes);
  manifestPaths.push(row.path);
  assert.ok(!path.isAbsolute(row.path) && !row.path.split("/").includes(".."));
  assert.equal(
    sha(fs.readFileSync(path.join(ROOT, row.path))),
    row.sha256,
    `frozen driver ${row.path}`,
  );
}
assert.equal(new Set(manifestPaths).size, manifestPaths.length);
const actualPaths = [".github/workflows/03-source-comparison.yml"];
function inputs(directory: string): void {
  for (const entry of fs.readdirSync(path.join(ROOT, directory), { withFileTypes: true })) {
    const file = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) inputs(file);
    else if (entry.name !== "manifest.json") actualPaths.push(file);
  }
}
inputs(".qualification/root-correctness");
assert.deepEqual(manifestPaths.toSorted(), actualPaths.toSorted());
assert.equal(process.version, "v24.14.0");
assert.equal(
  process.env.VIZE_LSP_CURRENT_BASELINE,
  undefined,
  "correctness run cannot enable timing/RSS observation",
);
assert.equal(
  sha(fs.readFileSync(path.join(ROOT, "pnpm-lock.yaml"))),
  sha(fs.readFileSync(path.join(ROOT, "base/pnpm-lock.yaml"))),
);
const groups = [
  ["custody", 31],
  ["originalPacketTests", 8],
  ["locks", 4],
] as const;
const verified: Array<{ path: string; sha256: string }> = [];
for (const [group, count] of groups) {
  const rows: unknown = custody[group];
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, count);
  for (const row of rows) {
    record(row);
    assert.ok(typeof row.file === "string" || typeof row.path === "string");
    const file = typeof row.file === "string" ? row.file : row.path;
    assert.ok(typeof file === "string");
    assert.ok(!file.startsWith("/") && !file.split("/").includes(".."));
    assert.ok(typeof row.sha256 === "string");
    for (const role of ["base", "head"])
      assert.equal(
        sha(fs.readFileSync(path.join(ROOT, role, file))),
        row.sha256,
        `${role}/${file}`,
      );
    if (file.startsWith("tests/_fixtures/differential/lsp/code-action-utf16-original/"))
      assert.equal(
        sha(
          fs.readFileSync(
            path.join(ROOT, ".qualification/root-correctness/original", path.basename(file)),
          ),
        ),
        row.sha256,
        `frozen oracle ${file}`,
      );
    verified.push({ path: file, sha256: row.sha256 });
  }
}
for (const [role, revision] of [
  ["base", BASE],
  ["head", HEAD],
] as const) {
  const source = path.join(ROOT, role);
  clean(source, revision);
  for (const tree of ["tests", "tools", ".cargo"])
    assert.equal(
      git(path.join(ROOT, "base"), "rev-parse", `HEAD:${tree}`),
      git(path.join(ROOT, "head"), "rev-parse", `HEAD:${tree}`),
      `${tree} host tree byte custody`,
    );
  assert.equal(
    fs.existsSync(path.join(source, "node_modules")),
    false,
    "new source-local dependency alias",
  );
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(source, "node_modules"), "dir");
  fs.mkdirSync(path.join(source, "tests/node_modules"), { recursive: true });
  const provider = path.join(process.env.RUNNER_TEMP ?? ROOT, "project-root-vue/node_modules/vue");
  const metadata = readJson(path.join(provider, "package.json"));
  record(metadata);
  assert.equal(metadata.name, "vue");
  assert.equal(metadata.version, "3.6.0-beta.10");
  assert.equal(
    sha(fs.readFileSync(path.join(provider, "package.json"))),
    "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
  );
  fs.symlinkSync(provider, path.join(source, "tests/node_modules/vue"), "dir");
  clean(source, revision);
}
const corsaRoot = path.join(ROOT, "node_modules/@typescript/typescript-linux-x64");
const corsaMetadata = readJson(path.join(corsaRoot, "package.json"));
record(corsaMetadata);
assert.equal(corsaMetadata.name, "@typescript/typescript-linux-x64");
assert.equal(corsaMetadata.version, "7.0.2");
const corsa = fs.realpathSync(path.join(corsaRoot, "lib/tsc"));
fs.accessSync(corsa, fs.constants.X_OK);
assert.equal(
  sha(fs.readFileSync(corsa)),
  "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4",
);
await captured("rustc", ["-Vv"], ROOT, "rustc-identity");
await captured("cargo", ["--version"], ROOT, "cargo-identity");
// The root driver checkout is shallow. Import the already verified source
// objects locally so the policy tests can compare BASE instead of skipping it.
await captured(
  "git",
  ["fetch", "--no-tags", "./base/.git", BASE],
  ROOT,
  "retirement-baseline-import",
  process.env,
  { capMs: 30_000 },
);
assert.equal(git(ROOT, "rev-parse", BASE), BASE);
clean(path.join(ROOT, "base"), BASE);
clean(path.join(ROOT, "head"), HEAD);
await captured(
  process.execPath,
  ["--test", "--test-reporter=tap", "tests/tooling/retired-tooling-languages.test.ts"],
  ROOT,
  "retirement-policy",
  { ...process.env, BASE_SHA: BASE },
);
const retirement = fs.readFileSync(
  path.join(EVIDENCE, "commands/retirement-policy/stdout.bin"),
  "utf8",
);
for (const line of ["# tests 4", "# pass 4", "# fail 0", "# skipped 0"])
  assert.ok(retirement.includes(line), line);
save(path.join(EVIDENCE, "source-custody-verified.json"), {
  sources: { base: BASE, head: HEAD },
  verified,
  unchangedHostTrees: ["tests", "tools", ".cargo"],
  corsa: { path: corsa, sha256: sha(fs.readFileSync(corsa)), package: corsaMetadata },
  sourceBuildsRun: 0,
  performanceQualification: false,
});
