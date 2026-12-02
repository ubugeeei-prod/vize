import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
const excluded = new Set(["cache", "preflight-cache", "same-bytes-copy", "node_modules"]);
const files: string[] = [];
function collect(directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (!excluded.has(entry.name)) collect(path);
    } else if (entry.isFile()) files.push(path);
  }
}
collect("evidence");
assert(files.length > 0, "partial evidence must exist even after failure");
const list = ".cache-campaign-archive-files";
writeFileSync(list, files.join("\0") + "\0");
try {
  const result = spawnSync(
    "tar",
    ["-czf", "cache-campaign-evidence.tgz", "--null", "--verbatim-files-from", "-T", list],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
} finally {
  rmSync(list);
}
