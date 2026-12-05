import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileCensus } from "./custody.mjs";
// Consumer-side check after the official artifact ZIP digest+CRC has been
// verified independently. This never fills missing files from an archive.
export function validateReturned(root) {
  const expected = JSON.parse(readFileSync(path.join(root, "returned-census.json"), "utf8"));
  assert(Array.isArray(expected) && expected.length > 0);
  const files = fileCensus(root).filter((row) => row.file !== "returned-census.json");
  assert.deepEqual(
    files.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })),
    expected.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })),
  );
  for (const role of ["base", "head"]) {
    assert(
      expected.some((row) => row.file === `${role}-smallvec-source/.cargo_vcs_info.json`),
      "literal archived hidden source body required",
    );
    assert(
      expected.some((row) => row.file === `${role}-smallvec-source/.cargo-ok`),
      "literal observed hidden Cargo metadata required",
    );
  }
  return {
    files: files.length,
    physical_hidden_registry_members: true,
    qualification_credit: false,
  };
}
