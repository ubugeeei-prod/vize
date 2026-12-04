import assert from "node:assert/strict";

export function parseNativeVector(vector: Uint8Array): string[] {
  assert(vector.length > 0 && vector.at(-1) === 0, "Incomplete original Rust path vector");
  const paths = new TextDecoder("utf-8", { fatal: true }).decode(vector).slice(0, -1).split("\0");
  assert(
    paths.every(
      (path) =>
        path &&
        !path.startsWith("/") &&
        !path.split("/").some((part) => ["", ".", ".."].includes(part)),
    ),
    "Foreign native corpus path",
  );
  assert.equal(new Set(paths).size, paths.length, "Duplicate original Rust logical path");
  return paths;
}
