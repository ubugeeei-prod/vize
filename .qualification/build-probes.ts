import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, statSync, chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readJson, sha, sides, type BinaryRecord, type SourceRecord, type Side } from "./types.ts";

type Artifact = {
  reason?: string;
  target?: { name?: string; kind?: string[] };
  executable?: string;
  features?: string[];
  profile?: {
    test?: boolean;
    opt_level?: string;
    debug_assertions?: boolean;
    overflow_checks?: boolean;
  };
  filenames?: string[];
  linked_paths?: string[];
};
const fileHash = (filename: string) => sha(readFileSync(filename));
const sources = readJson<Record<Side, SourceRecord>>("evidence/sources.json");
const records = {} as Record<Side, BinaryRecord>;
for (const side of sides) {
  const root = path.resolve(side);
  const rows = readFileSync(`evidence/${side}-release-build.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Artifact);
  const cliRows = rows.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      row.target?.name === "vize" &&
      row.target.kind?.length === 1 &&
      row.target.kind[0] === "bin" &&
      row.executable?.endsWith("/x86_64-unknown-linux-gnu/release/vize"),
  );
  assert.equal(cliRows.length, 1);
  const cliArtifact = cliRows[0]!;
  assert.deepEqual(cliArtifact.features, ["default", "glyph", "maestro"]);
  assert.equal(cliArtifact.profile?.test, false);
  assert.equal(cliArtifact.profile?.opt_level, "3");
  assert.equal(cliArtifact.profile?.debug_assertions, false);
  assert.equal(cliArtifact.profile?.overflow_checks, false);
  writeFileSync(
    "evidence/" + side + "-cli-cargo-artifact.json",
    JSON.stringify(cliArtifact, null, 2) + "\n",
  );
  function library(name: string): string {
    const filenames = [
      ...new Set(
        rows
          .filter(
            (row) =>
              row.reason === "compiler-artifact" &&
              row.filenames?.some((filename) =>
                filename.includes("/x86_64-unknown-linux-gnu/release/"),
              ) &&
              row.target?.name === name &&
              row.target.kind?.length === 1 &&
              row.target.kind[0] === "lib" &&
              row.profile?.test === false &&
              row.profile.opt_level === "3" &&
              row.profile.debug_assertions === false &&
              row.profile.overflow_checks === false,
          )
          .flatMap((row) => row.filenames?.filter((filename) => filename.endsWith(".rlib")) ?? []),
      ),
    ];
    assert.equal(filenames.length, 1, `${side} ${name}`);
    return filenames[0]!;
  }
  const libraries = Object.fromEntries(
    ["vize_carton", "mimalloc", "serde_json"].map((name) => [name, library(name)]),
  );
  const command = [
    "--edition=2024",
    "--target",
    "x86_64-unknown-linux-gnu",
    "-C",
    "opt-level=3",
    "-C",
    "lto=fat",
    "-C",
    "codegen-units=1",
    "-C",
    "panic=unwind",
    "--crate-name",
    `${side}_project_discovery`,
  ];
  // Cargo's actual layout can place an rlib under a package-specific build
  // directory. Preserve every emitted dependency and native search directory
  // instead of assuming the conventional target/release/deps layout.
  const dependencyDirectories = [
    ...new Set(
      rows.flatMap((row) =>
        row.reason === "compiler-artifact"
          ? (row.filenames
              ?.filter((filename) => /\.(rlib|rmeta)$/.test(filename))
              .map((filename) => path.dirname(filename)) ?? [])
          : [],
      ),
    ),
  ].sort();
  assert.ok(dependencyDirectories.length > 0);
  for (const directory of dependencyDirectories) command.push("-L", "dependency=" + directory);
  const nativeDirectories = [
    ...new Set(
      rows.flatMap((row) =>
        row.reason === "build-script-executed" ? (row.linked_paths ?? []) : [],
      ),
    ),
  ].sort();
  for (const directory of nativeDirectories) command.push("-L", directory);
  for (const [name, filename] of Object.entries(libraries))
    command.push("--extern", `${name}=${filename}`);
  command.push(`evidence/${side}-probe.rs`, "-o", `evidence/${side}-probe`);
  execFileSync("rustc", command, { stdio: "inherit" });
  const originalBinary = path.join(root, "target/x86_64-unknown-linux-gnu/release/vize");
  assert.ok(statSync(originalBinary).isFile());
  assert.equal(cliArtifact.executable, originalBinary);
  const binary = path.resolve(`evidence/${side}-vize`);
  copyFileSync(originalBinary, binary);
  chmodSync(binary, statSync(originalBinary).mode);
  assert.equal(fileHash(binary), fileHash(originalBinary));
  assert.equal(
    execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    sources[side].head,
  );
  assert.equal(
    execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=no"], {
      encoding: "utf8",
    }).trim(),
    "",
  );
  records[side] = {
    probe: { path: `evidence/${side}-probe`, sha256: fileHash(`evidence/${side}-probe`) },
    cli: {
      path: binary,
      sourcePath: originalBinary,
      sha256: fileHash(binary),
      bytes: statSync(binary).size,
    },
    libraries: Object.fromEntries(
      Object.entries(libraries).map(([name, filename]) => [
        name,
        { path: filename, sha256: fileHash(filename) },
      ]),
    ),
    probeCompileCommand: ["rustc", ...command],
  };
}
writeFileSync("evidence/binaries.json", JSON.stringify(records, null, 2) + "\n");
