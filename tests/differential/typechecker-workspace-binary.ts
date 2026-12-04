import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./harness.mjs";
import type { WorkspaceReceipt, WorkspaceSource } from "./typechecker.ts";

const legacy = /^target\/ci\/deps\/fix_history_diagnostics-[a-f0-9]+(?:\.exe)?$/;
const cargoUnit =
  /^target\/ci\/build\/vize_canon\/([a-f0-9]{16})\/out\/fix_history_diagnostics-\1(?:\.exe)?$/;

export function physicalBinary(binary: WorkspaceReceipt["binary"], source: WorkspaceSource) {
  const root = fs.realpathSync(source.workspaceRoot);
  const actual = fs.realpathSync(binary.path);
  assert.equal(actual, path.resolve(binary.path), "listed executable must already be canonical");
  const relative = path.relative(root, actual).replaceAll("\\", "/");
  assert(legacy.test(relative) || cargoUnit.test(relative), "foreign listed fixture executable");
  const stat = fs.lstatSync(actual);
  assert(stat.isFile());
  if (process.platform !== "win32") assert(stat.mode & 0o111, "listed file is not executable");
  assert.equal(sha256(fs.readFileSync(actual)), binary.sha256, "listed pre-run executable changed");
  return binary.sha256;
}
