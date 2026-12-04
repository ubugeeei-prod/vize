import assert from "node:assert/strict";
import path from "node:path";
import { createHash } from "node:crypto";
import { TARGETS } from "./catalog.mjs";
export const SMALLVEC = Object.freeze({
  version: "1.16.3",
  package_id: "registry+https://github.com/rust-lang/crates.io-index#smallvec@1.16.3",
  registry: "index.crates.io-1949cf8c6b5b557f",
  archive_sha256: "5b3dc8af474f516a851ff4bd12db780f948b9250ad37211e4eec0bccea54e01b",
  files: Object.freeze({
    "Cargo.toml": "9783b4b8e7ddd67127e76640f29ee694045d48c09eb7ca3c3ed0f153684c05df",
    "src/lib.rs": "c95ee991a165908b650df4a0e6473d357294137baa4bfff415e58f9bfacccec0",
  }),
});
export const smallvecFeatures = (role) => {
  assert(["base", "head"].includes(role));
  return role === "head" ? ["const_generics", "serde", "union"] : ["serde", "union"];
};
export function validateSmallvecWorkspace(cargo, lock, role) {
  assert(Buffer.isBuffer(cargo) && Buffer.isBuffer(lock));
  const features = role === "head" ? '["const_generics", "union"]' : '["union"]';
  smallvecFeatures(role);
  assert.deepEqual(cargo.toString("utf8").match(/^smallvec = .*$/gmu), [
    `smallvec = { version = "=1.16.3", features = ${features} }`,
  ]);
  const packages = lock
    .toString("utf8")
    .split(/^\[\[package\]\]\r?\n/gmu)
    .filter((block) => /^name = "smallvec"$/mu.test(block));
  assert.equal(packages.length, 1);
  assert.equal(
    packages[0].trim(),
    `name = "smallvec"\nversion = "1.16.3"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "${SMALLVEC.archive_sha256}"\ndependencies = [\n "serde",\n]`,
  );
}
function immutable(value) {
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) immutable(item);
    Object.freeze(value);
  }
  return value;
}
export function validateSmallvecArtifact(records, binding) {
  const selected = records.filter(
    (record) =>
      record.reason === "compiler-artifact" &&
      (record.target?.name === "smallvec" || /#smallvec@/u.test(record.package_id ?? "")),
  );
  assert.equal(selected.length, 1, "exactly one actual smallvec library Cargo artifact required");
  const record = JSON.parse(JSON.stringify(selected[0]));
  const cargo_home = path.posix.join(path.posix.dirname(binding.target_root), "cargo-home");
  const source_root = `${cargo_home}/registry/src/${SMALLVEC.registry}/smallvec-${SMALLVEC.version}`;
  assert.equal(record.package_id, SMALLVEC.package_id);
  assert.equal(record.manifest_path, `${source_root}/Cargo.toml`);
  assert.deepEqual(record.target, {
    kind: ["lib"],
    crate_types: ["lib"],
    name: "smallvec",
    src_path: `${source_root}/src/lib.rs`,
    edition: "2018",
    doc: true,
    doctest: true,
    test: true,
  });
  assert.equal(record.executable, null);
  assert.equal(record.fresh, false);
  assert.deepEqual(record.features, smallvecFeatures(binding.role));
  assert.deepEqual(record.profile, {
    opt_level: "3",
    debuginfo: 0,
    debug_assertions: false,
    overflow_checks: false,
    test: false,
  });
  assert(Array.isArray(record.filenames));
  assert.equal(record.filenames.length, 2);
  const prefix = `${binding.target_root}/${TARGETS[binding.arch].triple}/ci-opt/`;
  for (const name of record.filenames)
    assert(name.startsWith(prefix), "smallvec output outside fresh owning target");
  const suffix = record.filenames[0].slice(prefix.length);
  assert(
    /^deps\/libsmallvec-[a-f0-9]{16}\.rlib$/u.test(suffix) ||
      /^build\/smallvec\/([a-f0-9]{16})\/out\/libsmallvec-\1\.rlib$/u.test(suffix),
    "unexpected actual smallvec rlib layout",
  );
  assert.equal(record.filenames[1], record.filenames[0].replace(/\.rlib$/u, ".rmeta"));
  return immutable({
    cargo_home,
    source_root,
    record,
    record_sha256: createHash("sha256").update(JSON.stringify(record)).digest("hex"),
  });
}
