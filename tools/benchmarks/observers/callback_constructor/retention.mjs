import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { census } from "./files.mjs";
// Consumer check after official ZIP ID/run/size/digest and all CRCs are verified.
// It never creates a missing returned member from the independent crate archive.
export function validateReturned(root) {
  const expected = JSON.parse(readFileSync(path.join(root, "physical-file-census.json"), "utf8"));
  const current = census(root).filter((row) => row.file !== "physical-file-census.json");
  assert.deepEqual(
    current.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })),
    expected.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 })),
  );
  for (const role of ["base", "head"]) {
    const prefix = `dependencies/smallvec-1.16.3/${role}-smallvec-source/`;
    assert(
      expected.some((row) => row.file === prefix + ".cargo_vcs_info.json"),
      "literal actual hidden archived source body required",
    );
  }
  return {
    physical_members: current.length,
    hidden_source_members_retained: true,
    qualification_credit: false,
  };
}
