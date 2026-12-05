import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { authority, archiveArgs, dependencySource, requireDownload } from "./archive.mjs";
import { fileBytes, receipt } from "./files.mjs";
import { validateSmallvecWorkspace, SMALLVEC } from "./dependency-contract.mjs";
export function archiveDirectory(evidence) {
  return path.join(evidence, "dependencies/smallvec-1.16.3");
}
export function prepareSmallvecArchive(run, sources, evidence, env, manifest) {
  const out = archiveDirectory(evidence);
  mkdirSync(out, { recursive: true });
  run(
    "smallvec-locked-archive-download",
    "/usr/bin/curl",
    archiveArgs(out),
    sources.driver.root,
    env,
    120000,
  );
  requireDownload(
    manifest.last_command,
    out,
    readFileSync(path.join(out, "smallvec-archive.headers"), "utf8"),
  );
  const file = path.join(out, "smallvec-1.16.3.crate");
  for (const role of ["base", "head"]) {
    validateSmallvecWorkspace(
      fileBytes(path.join(sources[role].root, "Cargo.toml")),
      fileBytes(path.join(sources[role].root, "Cargo.lock")),
      role,
    );
    assert.equal(authority(sources[role].root, file).parsed.files.length, 11);
  }
  return receipt(file);
}
export function smallvecSourceCustody(variant, evidence, capture = false) {
  const out = archiveDirectory(evidence),
    file = path.join(out, "smallvec-1.16.3.crate");
  validateSmallvecWorkspace(
    fileBytes(path.join(variant.source_root, "Cargo.toml")),
    fileBytes(path.join(variant.source_root, "Cargo.lock")),
    variant.role,
  );
  const dependency = dependencySource(
    variant.source_root,
    variant.smallvec.record,
    file,
    out,
    variant.role,
    capture,
  );
  assert.equal(dependency.files.length, 11);
  const cached = receipt(
    path.join(
      variant.smallvec.cargo_home,
      "registry/cache",
      SMALLVEC.registry,
      "smallvec-1.16.3.crate",
    ),
  );
  assert.equal(cached.bytes, dependency.archive.bytes);
  assert.equal(cached.sha256, dependency.archive.sha256);
  return { ...dependency, cache_archive: cached };
}
export function guardArchive(prior) {
  assert.deepEqual(receipt(prior.file), prior);
}
