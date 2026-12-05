import assert from "node:assert/strict";
import { accessSync, constants, realpathSync } from "node:fs";
import path from "node:path";
import { receipt } from "./custody.mjs";
export function toolPath(name, env = process.env) {
  const paths = path.isAbsolute(name)
    ? [name]
    : (env.PATH ?? "")
        .split(path.delimiter)
        .filter(Boolean)
        .map((dir) => path.join(dir, name));
  for (const candidate of paths) {
    try {
      accessSync(candidate, constants.X_OK);
      return realpathSync(candidate);
    } catch {}
  }
  assert.fail(`actual executable missing: ${name}`);
}
export function toolReceipts() {
  return Object.fromEntries(
    [
      process.execPath,
      "cargo",
      "rustc",
      "rustup",
      "gcc",
      "ldd",
      "valgrind",
      "/usr/bin/curl",
      "/usr/bin/readelf",
      "/usr/bin/nm",
      "/usr/bin/objdump",
    ].map((name) => [name, { resolved: toolPath(name), ...receipt(toolPath(name)) }]),
  );
}
export function guardTools(rows) {
  for (const [name, row] of Object.entries(rows)) {
    assert.equal(toolPath(name), row.resolved);
    const { resolved, ...prior } = row;
    assert.deepEqual(receipt(resolved), prior);
  }
}
export function valgrindVersion(raw) {
  assert.equal(raw.row.status, 0);
  assert.equal(raw.row.signal, null);
  assert.equal(raw.row.error, null);
  assert.equal(raw.stderr, "");
  const match = raw.stdout.match(/^valgrind-(\d+\.\d+\.\d+)\n$/u);
  assert(match);
  return match[1];
}
