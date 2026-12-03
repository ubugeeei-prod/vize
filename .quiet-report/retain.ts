/** Retain the exact already-built normal executables before subsequent observations. */
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  sha256,
  writeJson,
} from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

const workspace = process.env.GITHUB_WORKSPACE;
assert(workspace);
const root = join(workspace, "performance-observation");
const out = join(root, "normal-executables");
mkdirSync(out);
const images = [];
for (const role of ["base", "head"] as const) {
  const receipt = JSON.parse(readFileSync(join(root, "build", `${role}.json`), "utf8"));
  assert.equal(receipt.sourceSha, process.env[`${role.toUpperCase()}_SHA`]);
  assert.equal(sha256(receipt.binary), receipt.binarySha256);
  const destination = join(out, role);
  copyFileSync(receipt.binary, destination);
  assert.equal(sha256(destination), receipt.binarySha256);
  images.push({
    role,
    source: receipt.sourceSha,
    bytes: statSync(destination).size,
    sha256: receipt.binarySha256,
  });
}
const provider = realpathSync(
  join(workspace, "driver/node_modules/@typescript/typescript-linux-x64/lib/tsc"),
);
const destination = join(out, "corsa");
copyFileSync(provider, destination);
assert.equal(sha256(destination), sha256(provider));
writeJson(join(out, "manifest.json"), {
  images,
  provider: { path: provider, bytes: statSync(destination).size, sha256: sha256(destination) },
});
