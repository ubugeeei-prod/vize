/** Preserve the actual untouched shipping executable before every optional observer operation. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, copyFileSync, chmodSync, statSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { readJson, isSourceRecords, isRetainedCli } from "./schema.ts";
import {
  cargoRows,
  coreLibraries,
  procMacros,
  fileHash,
  compilerIdentity,
  normalProfile,
  target,
  retainBinary,
} from "./cargo-artifacts.ts";
const [side, workspaceArg] = process.argv.slice(2);
assert((side === "base" || side === "head") && workspaceArg);
const workspace = resolve(workspaceArg),
  root = join(workspace, side),
  out = join(workspace, "evidence");
const sources = readJson(join(out, "sources.json"), isSourceRecords);
const source = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  tree = execFileSync("git", ["-C", root, "rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
assert.equal(source, sources[side].head);
assert.equal(tree, sources[side].tree);
assert.equal(
  execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=all"], {
    encoding: "utf8",
  }).trim(),
  "",
);
const original = join(root, "target", target, "release", "vize"),
  binary = join(out, `${side}-vize`),
  receipt = join(out, `${side}-cli-retained.json`);
const cli = retainBinary(original, binary, receipt, source, tree);
const rows = cargoRows(join(out, `${side}-release-build.jsonl`));
const matches = rows.filter(
  (row) =>
    row.reason === "compiler-artifact" &&
    row.target?.name === "vize" &&
    row.target.kind?.length === 1 &&
    row.target.kind[0] === "bin" &&
    row.executable === original,
);
assert.equal(matches.length, 1);
const artifact = matches[0]!;
assert(normalProfile(artifact));
assert.deepEqual(artifact.features, ["default", "glyph", "maestro"]);
const complete = {
  source,
  tree,
  cli,
  artifact,
  compiler: compilerIdentity(),
  libraries: coreLibraries(rows),
  procMacros: procMacros(rows),
};
assert(isRetainedCli(complete));
writeFileSync(receipt, JSON.stringify(complete, null, 2) + "\n");
