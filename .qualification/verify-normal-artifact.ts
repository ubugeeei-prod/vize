/** Verify downloaded bytes without rewriting their original build receipt. */
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { exactKeys, object } from "./native-cache/cache-campaign-schema.ts";

export function verifyArtifact(owner: string, expectedSource: string, role: "base" | "head") {
  const manifest: unknown = JSON.parse(readFileSync(join(owner, "payload.json"), "utf8"));
  object(manifest, "normal payload manifest required");
  assert.equal(manifest.schema, "vize.normal-cli-qualification-payload");
  assert.equal(manifest.version, 1);
  assert.equal(manifest.role, role);
  assert.equal(manifest.source, expectedSource);
  assert(Array.isArray(manifest.files));
  const names: string[] = [];
  for (const file of manifest.files) {
    object(file, "payload file binding required");
    exactKeys(file, ["name", "sha256", "bytes"], "unexpected payload binding fields");
    assert(
      typeof file.name === "string" &&
        ["vize", "build.json", "build.json.stdout.jsonl", "build.json.stderr.txt"].includes(
          file.name,
        ),
    );
    assert(!names.includes(file.name), "duplicate payload binding");
    names.push(file.name);
    assert.equal(sha256(join(owner, file.name)), file.sha256);
    assert.equal(statSync(join(owner, file.name)).size, file.bytes);
  }
  assert.deepEqual(names.sort(), [
    "build.json",
    "build.json.stderr.txt",
    "build.json.stdout.jsonl",
    "vize",
  ]);
  const receipt: unknown = JSON.parse(readFileSync(join(owner, "build.json"), "utf8"));
  object(receipt, "normal build receipt required");
  assert.equal(receipt.sourceSha, expectedSource);
  assert.equal(receipt.role, role);
  assert.equal(receipt.treeSha, manifest.tree);
  assert.equal(receipt.binarySha256, sha256(join(owner, "vize")));
  assert.equal(receipt.binaryBytes, statSync(join(owner, "vize")).size);
  assert.equal(receipt.targetStartedEmpty, true);
  assert.equal(receipt.allocation, false);
  object(receipt.cargoArtifact, "actual Cargo artifact required");
  assert.equal(receipt.cargoArtifact.fresh, false);
  assert(Array.isArray(receipt.cargoArtifact.features));
  assert.equal(receipt.cargoArtifact.features.includes("profiling"), false);
  object(receipt.profile, "normal profile required");
  assert.equal(receipt.profile.name, "ci-opt");
  object(receipt.profile.artifact, "normal artifact profile required");
  assert.equal(receipt.profile.artifact.opt_level, "3");
  assert.equal(receipt.profile.artifact.debug_assertions, false);
  assert.equal(receipt.profile.artifact.test, false);
  assert(typeof receipt.rustc === "string" && receipt.rustc.startsWith("rustc 1.100.0 "));
  return {
    manifest,
    receipt,
    relocation: {
      originalPath: receipt.binary,
      measurementPath: join(owner, "vize"),
      sha256: receipt.binarySha256,
      bytes: receipt.binaryBytes,
      policy: "retain original receipt unmodified; same-byte relocation only",
    },
  };
}
