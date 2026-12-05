import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { recordedCommand } from "./commands.mjs";
import { save } from "./state.mjs";
import { fileCensus } from "./custody.mjs";
export function executeAndMerge(out, label, executable, args, options) {
  const result = recordedCommand(out, label, executable, args, { ...options, readOutput: false });
  writeFileSync(path.join(out, `${label}.exit`), String(result.row.status) + "\n");
  const file = path.join(out, "manifest.json"),
    fresh = JSON.parse(readFileSync(file, "utf8"));
  fresh.bootstrap_commands ??= [];
  fresh.bootstrap_commands.push(result.row);
  save(file, fresh);
  save(
    path.join(out, "returned-census.json"),
    fileCensus(out).filter((row) => row.file !== "returned-census.json"),
  );
  assert.equal(result.row.error, null);
  assert.equal(result.row.signal, null);
  assert.equal(
    result.row.status,
    0,
    `${label} failed; raw partial phase and fresh child manifest retained`,
  );
  return result.row;
}
