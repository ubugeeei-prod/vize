import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  existsSync,
  copyFileSync,
  chmodSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  isArtifact,
  type Artifact,
  type LibraryEvidence,
  type CompilerIdentity,
} from "./schema.ts";
import { sha } from "./types.ts";
export const target = "x86_64-unknown-linux-gnu";
export const coreNames = [
  "vize_carton",
  "mimalloc",
  "serde_json",
  "serde",
  "vize_l0",
  "vize_l1",
] as const;
export const fileHash = (filename: string) => sha(readFileSync(filename));
export function cargoRows(filename: string): Artifact[] {
  return readFileSync(filename, "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const value: unknown = JSON.parse(line);
      assert(isArtifact(value), "invalid Cargo artifact schema");
      return value;
    });
}
export function normalProfile(row: Artifact): boolean {
  return (
    row.profile?.test === false &&
    row.profile.opt_level === "3" &&
    row.profile.debug_assertions === false &&
    row.profile.overflow_checks === false
  );
}
export function coreLibraries(rows: Artifact[]): Record<string, LibraryEvidence> {
  const result: Record<string, LibraryEvidence> = {};
  for (const name of coreNames) {
    const matches = rows.filter(
      (row) =>
        row.reason === "compiler-artifact" &&
        row.target?.name === name &&
        row.target.kind?.length === 1 &&
        row.target.kind[0] === "lib" &&
        normalProfile(row) &&
        row.filenames?.some(
          (file) => file.includes("/" + target + "/release/") && file.endsWith(".rlib"),
        ),
    );
    assert.equal(matches.length, 1, `one product-target library required: ${name}`);
    const row = matches[0]!;
    const files = row.filenames?.filter((file) => file.endsWith(".rlib"));
    assert(files && files.length === 1);
    const file = files[0]!;
    assert(
      !row.features?.includes("micro-profiling"),
      "ordinary libraries must exclude source-operation instrumentation",
    );
    result[name] = { path: file, sha256: fileHash(file), artifact: row };
  }
  return result;
}
export function procMacros(rows: Artifact[]): LibraryEvidence[] {
  return rows
    .filter((row) => row.reason === "compiler-artifact" && row.target?.kind?.includes("proc-macro"))
    .flatMap((row) =>
      (row.filenames ?? []).map((file) => ({ path: file, sha256: fileHash(file), artifact: row })),
    );
}
export function compilerIdentity(): CompilerIdentity {
  const path = execFileSync("rustup", ["which", "rustc"], { encoding: "utf8" }).trim();
  const version = execFileSync(path, ["--version", "--verbose"], { encoding: "utf8" });
  assert(version.startsWith("rustc 1.100.0 "));
  return {
    path,
    sha256: fileHash(path),
    version,
    sysroot: execFileSync(path, ["--print", "sysroot"], { encoding: "utf8" }).trim(),
    target,
    targetLibdir: execFileSync(path, ["--target", target, "--print", "target-libdir"], {
      encoding: "utf8",
    }).trim(),
  };
}

export function retainBinary(
  original: string,
  binary: string,
  receipt: string,
  source: string,
  tree: string,
) {
  assert(statSync(original).isFile());
  assert.equal(existsSync(binary), false);
  copyFileSync(original, binary);
  chmodSync(binary, statSync(original).mode & 0o555);
  const cli = {
    path: binary,
    sourcePath: original,
    sha256: fileHash(binary),
    bytes: statSync(binary).size,
  };
  assert.equal(cli.sha256, fileHash(original));
  writeFileSync(
    receipt,
    JSON.stringify(
      { source, tree, cli, state: "binary retained before optional metadata/observer validation" },
      null,
      2,
    ) + "\n",
  );
  return cli;
}
