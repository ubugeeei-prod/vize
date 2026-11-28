import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { SPEC } from "./design.ts";
import { sha256 } from "./invariants.ts";

// Physical workspace members and patched path providers, audited from the
// fixed Cargo.toml. Cover whole native source roots, not only crates/.
export const NATIVE_SOURCE_ROOTS = [
  "crates",
  "davinci",
  "upstream/forks",
  ".cargo",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "npm/native",
  "npm/builder/parcel-native",
  "tools/benchmarks/crates",
  "tests/davinci_test_support",
  "tests/vize_test_runner",
  "examples/poc-moonbit",
  "examples/poc-coffeescript",
  "examples/poc-astro",
  "examples/poc-angular",
  "examples/poc-support",
  "examples/poc-python",
  "examples/poc-solid",
  "examples/poc-svelte",
] as const;
export function cargoWorkspacePaths(text: string): readonly string[] {
  const members = /^members\s*=\s*\[([\s\S]*?)^\]/m.exec(text);
  assert.ok(members, "fixed workspace must retain its explicit literal members array");
  const memberPaths = [...members[1]!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
  const dependencyPaths = [...text.matchAll(/\bpath\s*=\s*"([^"]+)"/g)].map((match) => match[1]!);
  const paths = [...new Set([...memberPaths, ...dependencyPaths])].sort();
  assert.ok(paths.length > 0);
  for (const input of paths) {
    assert.match(
      input,
      /^[A-Za-z0-9_./-]+$/,
      "nonliteral workspace paths need a new reviewed source closure",
    );
    assert.ok(!input.split("/").includes(".."));
    assert.ok(
      NATIVE_SOURCE_ROOTS.some((root) => input === root || input.startsWith(root + "/")),
      `workspace member/patch escapes native source closure: ${input}`,
    );
  }
  return paths;
}

interface BlobIdentity {
  readonly bytes: number;
  readonly sha256: string;
}
interface Change {
  readonly file: string;
  readonly before: BlobIdentity | null;
  readonly after: BlobIdentity | null;
}
function git(cwd: string, args: readonly string[]): Buffer {
  const result = spawnSync("/usr/bin/git", args, {
    cwd,
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, "native input source query failed");
  return result.stdout;
}
function blob(cwd: string, ref: string, filename: string): BlobIdentity | null {
  const result = spawnSync("/usr/bin/git", ["show", `${ref}:${filename}`], {
    cwd,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120000,
  });
  assert.equal(result.error, undefined);
  if (result.status !== 0) {
    assert.equal(result.status, 128);
    assert.equal(
      git(cwd, ["ls-tree", "--name-only", ref, "--", filename]).length,
      0,
      "a present source blob cannot silently disappear from the proof",
    );
    return null;
  }
  return { bytes: result.stdout.length, sha256: sha256(result.stdout) };
}
/** Source queries only. A's real production drift is retained, never waived. */
export function nativeSourceClosure(
  cwd: string,
  variant: "A" | "B",
  receiptFiles: readonly string[],
  out: string,
): void {
  const after = variant === "A" ? SPEC.base : SPEC.head;
  const scope = [...new Set([...NATIVE_SOURCE_ROOTS, ...receiptFiles])];
  const cargoProof = [SPEC.native.source, after].map((ref) => {
    const bytes = git(cwd, ["show", `${ref}:Cargo.toml`]);
    return {
      ref,
      bytes: bytes.length,
      sha256: sha256(bytes),
      literalWorkspaceAndPatchPaths: cargoWorkspacePaths(bytes.toString("utf8")),
    };
  });
  writeFileSync(
    path.join(out, `native-Cargo-workspace-${variant}.json`),
    JSON.stringify(cargoProof, null, 2) + "\n",
  );
  const files = git(cwd, [
    "diff",
    "--name-only",
    "--no-renames",
    SPEC.native.source,
    after,
    "--",
    ...scope,
  ])
    .toString("utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .sort();
  const changes: Change[] = files.map((file) => ({
    file,
    before: blob(cwd, SPEC.native.source, file),
    after: blob(cwd, after, file),
  }));
  const changesSha256 = sha256(JSON.stringify(changes));
  const expected =
    variant === "A" ? SPEC.native.closureAChangesSha256 : SPEC.native.closureBChangesSha256;
  const sourceDiff = git(cwd, [
    "diff",
    "--binary",
    "--full-index",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--diff-algorithm=myers",
    SPEC.native.source,
    after,
    "--",
    ...scope,
  ]);
  writeFileSync(path.join(out, `native-675-vs-${variant}.diff`), sourceDiff);
  writeFileSync(
    path.join(out, `native-675-vs-${variant}.json`),
    JSON.stringify(
      {
        schema: "vize.oxlint.native-source-closure.v1",
        before: SPEC.native.source,
        after,
        scope,
        changes,
        changesSha256,
        historicalANativeEquivalence: false,
        fullProductNativeBeforeAfterCredit: false,
      },
      null,
      2,
    ) + "\n",
  );
  assert.equal(
    changesSha256,
    expected,
    "native dependency/build-input drift differs from the reviewed source closure",
  );
  if (variant === "B") {
    const test = "crates/vize_vitrine/src/napi/lint/file_collection/oxlint_html_profile/tests.rs";
    assert.deepEqual(files, [test]);
    assert.equal(
      git(cwd, ["diff", SPEC.native.source, after, "--", ...scope, `:!${test}`]).length,
      0,
      "B production native input drift is not waived as tests",
    );
    const delta = git(cwd, ["diff", "--unified=0", SPEC.native.source, after, "--", test])
      .toString("utf8")
      .split("\n")
      .filter(
        (line) =>
          (line.startsWith("+") && !line.startsWith("+++")) ||
          (line.startsWith("-") && !line.startsWith("---")),
      );
    assert.deepEqual(delta, ["+#[cfg(unix)]"]);
  }
}
