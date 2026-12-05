import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import path from "node:path";
import { receipt } from "./custody.mjs";
const REQUIRED = Object.freeze([
  "callgrind-amd64-linux",
  "callgrind-x86-linux",
  "vgpreload_core-amd64-linux.so",
  "vgpreload_core-x86-linux.so",
]);
// Static installed-package inventory, not a guest/tool compatibility trial.
// Actual ELF32 execution/counter success remains prospective until that exact
// source-bound first invocation; no substitute command receives process credit.
export function validateToolInventory(raw) {
  assert.equal(raw.row.status, 0);
  assert.equal(raw.row.error, null);
  assert.equal(raw.row.signal, null);
  assert.equal(raw.stderr, "");
  const files = raw.stdout.trimEnd().split("\n");
  assert(
    files.every(
      (file) =>
        path.posix.isAbsolute(file) && (file === "/." || path.posix.normalize(file) === file),
    ),
  );
  return REQUIRED.map((name) => {
    const matches = files.filter((file) => path.posix.basename(file) === name);
    assert.equal(matches.length, 1, `actual Valgrind32/64 support file ${name}`);
    return { name, file: matches[0] };
  });
}
export const PACKAGES = Object.freeze([
  "valgrind",
  "libc6:amd64",
  "libc6:i386",
  "libc6-dbg:amd64",
  "libc6-dbg:i386",
  "libc6-i386",
  "gcc-multilib",
  "g++-multilib",
]);
export function validatePackageInventory(raw) {
  assert.equal(raw.row.status, 0);
  assert.equal(raw.row.error, null);
  assert.equal(raw.row.signal, null);
  assert.equal(raw.stderr, "");
  const rows = raw.stdout.trimEnd().split("\n");
  assert.equal(rows.length, PACKAGES.length);
  assert(rows.every((row) => /^[a-z0-9:+.-]+\t\S+$/u.test(row)));
  assert.deepEqual(rows.map((row) => row.split("\t")[0]).sort(), [...PACKAGES].sort());
  return rows;
}
export function preflight(command) {
  const raw = command("installed-valgrind-files", "dpkg-query", ["-L", "valgrind"]);
  const tools = validateToolInventory(raw).map((row) => ({
    ...row,
    physical: receipt(realpathSync(row.file)),
  }));
  const packages = command("installed-multilib-packages", "dpkg-query", [
    "-W",
    "-f=${binary:Package}\t${Version}\n",
    ...PACKAGES,
  ]);
  const rows = validatePackageInventory(packages);
  command("gcc-multilib-search-paths", "gcc", ["-m32", "-print-search-dirs"]);
  const loader = receipt(realpathSync("/lib/ld-linux.so.2"));
  command("actual-i686-loader-metadata", "/usr/bin/readelf", ["-h", "-n", loader.file], {
    readOutput: false,
  });
  return {
    tools,
    packages: rows,
    loader,
    executed_Vize_preflight_processes: 0,
    compatibility_proof:
      "pending actual bound ELF32 captures and fixed first counter invocation; installed inventory alone is not execution proof",
  };
}
export function guardMultilib(prior) {
  for (const row of prior.tools) assert.deepEqual(receipt(realpathSync(row.file)), row.physical);
  assert.deepEqual(receipt(prior.loader.file), prior.loader);
}
