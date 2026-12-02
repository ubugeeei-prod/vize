import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, statSync, chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readJson, sha, sides, type BinaryRecord, type SourceRecord, type Side } from "./types.ts";

type Artifact = {
  reason?: string;
  target?: { name?: string; kind?: string[] };
  profile?: { test?: boolean };
  filenames?: string[];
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
  function library(name: string): string {
    const filenames = [
      ...new Set(
        rows
          .filter(
            (row) =>
              row.reason === "compiler-artifact" &&
              row.target?.name === name &&
              row.target.kind?.length === 1 &&
              row.target.kind[0] === "lib" &&
              !row.profile?.test,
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
    "-L",
    `dependency=${root}/target/release/deps`,
  ];
  for (const [name, filename] of Object.entries(libraries))
    command.push("--extern", `${name}=${filename}`);
  command.push(`evidence/${side}-probe.rs`, "-o", `evidence/${side}-probe`);
  execFileSync("rustc", command, { stdio: "inherit" });
  const originalBinary = path.join(root, "target/release/vize");
  assert.ok(statSync(originalBinary).isFile());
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
