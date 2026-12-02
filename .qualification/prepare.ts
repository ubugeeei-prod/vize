import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { base, head, sha, sides, type SourceRecord, type Side } from "./types.ts";

mkdirSync("evidence", { recursive: true });
const git = (root: string, ...args: string[]) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();

function sourceFunction(text: string, name: string) {
  const matches = [...text.matchAll(new RegExp(`^pub(?:\\([^\\n]*\\))? fn ${name}\\(`, "gm"))];
  assert.equal(matches.length, 1, name);
  const match = matches[0]!;
  const start = match.index;
  const opening = text.indexOf("{", start + match[0].length);
  assert.ok(opening >= 0);
  let depth = 1;
  let end = opening + 1;
  while (depth) {
    assert.ok(end < text.length);
    depth += Number(text[end] === "{") - Number(text[end] === "}");
    end++;
  }
  const original = text.slice(start, end);
  const visible = original.replace(/^pub(?:\([^\n]*\))? fn /, "fn ");
  return { original, visible };
}

function admission(text: string) {
  const start = text.indexOf("let configured = key");
  const end = text.indexOf(".unwrap_or_else(||", start);
  assert.ok(start >= 0 && end > start);
  const matches = [
    ...text.slice(start, end).matchAll(/\.or_else\(\|\| \{(.*?)\n            \}\)/gs),
  ];
  assert.equal(matches.length, 1);
  const original = matches[0]![1]!.trim();
  assert.ok(original.includes("type_checker"));
  const translated = original.replaceAll(
    "super::host::ProjectModel",
    "vize_carton::config::ProjectModel",
  );
  const observer = `fn admission_config_path(base: &Path, loaded: &AdmissionConfiguration) -> Option<PathBuf> {\n${translated}\n}`;
  return { original, observer };
}

const template = readFileSync(".qualification/probe.rs", "utf8");
const records = {} as Record<Side, SourceRecord>;
for (const side of sides) {
  const commit = side === "base" ? base : head;
  assert.equal(git(side, "rev-parse", "HEAD"), commit);
  assert.equal(git(side, "status", "--porcelain", "--untracked-files=no"), "");
  const configPath = "crates/vize/src/commands/check/runner/resolve/config.rs";
  const sessionPath = "crates/vize_canon/src/corsa_session_cache/lifecycle.rs";
  const admissionPath = "crates/vize_maestro/src/server/state/config/project.rs";
  const sourceFiles = Object.fromEntries(
    [configPath, sessionPath, admissionPath].map((filename) => [
      filename,
      readFileSync(path.join(side, filename)),
    ]),
  );
  const pieces: string[] = [];
  const functions: SourceRecord["functions"] = {};
  const entries: [string, string[]][] = [
    [
      configPath,
      ["project_config_path", "find_nearest_tsconfig_path", "find_nearest_tsconfig_path_within"],
    ],
    [sessionPath, ["project_tsconfig"]],
  ];
  for (const [filename, names] of entries) {
    for (const name of names) {
      const { original, visible } = sourceFunction(sourceFiles[filename]!.toString("utf8"), name);
      pieces.push(visible);
      functions[name] = {
        file: filename,
        sha256: sha(original),
        source: original,
        observerSha256: sha(visible),
      };
    }
  }
  const { original, observer } = admission(sourceFiles[admissionPath]!.toString("utf8"));
  pieces.push(observer);
  functions.admission_configured_path_expression = {
    file: admissionPath,
    sha256: sha(original),
    source: original,
    observerSha256: sha(observer),
    scope:
      "exact selected configured-path expression; the observer provides a minimal loaded-options carrier, existing borrowed base, and qualifies the ProjectModel import path; this is not the entire admission function",
  };
  const allocatorSource = readFileSync(path.join(side, "crates/vize/src/main.rs"), "utf8");
  assert.ok(allocatorSource.includes("fn main() {"));
  const allocator = allocatorSource
    .split("fn main() {", 1)[0]!
    .replace("//! Native CLI binary for Vize.", "// Native CLI binary for Vize.");
  const probe = template
    .replace("// SOURCE_FUNCTIONS", pieces.join("\n\n"))
    .replace("// SOURCE_ALLOCATOR", allocator);
  writeFileSync(`evidence/${side}-probe.rs`, probe);
  records[side] = {
    head: commit,
    tree: git(side, "rev-parse", "HEAD^{tree}"),
    functions,
    sourceFiles: Object.fromEntries(
      Object.entries(sourceFiles).map(([filename, bytes]) => [filename, sha(bytes)]),
    ),
    allocatorPreambleSha256: sha(allocator),
    probeSha256: sha(probe),
    profile:
      "benchmark-only Cargo example: release/default features; opt3/fat LTO/1CGU/normal mimalloc/cfg(test)=false; dev graph receipts retained",
    scope:
      "source-bound benchmark-only Cargo example diagnostic plus separately retained untouched shipping CLI; neither a cold LSP owner benchmark nor shipped-library equivalence claim",
  };
}
writeFileSync("evidence/sources.json", JSON.stringify(records, null, 2) + "\n");
