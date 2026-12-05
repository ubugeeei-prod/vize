import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, openSync, readSync, closeSync } from "node:fs";
import path from "node:path";
import { PIN, EXAMPLE, ROLES } from "./state.mjs";
import { receipt, bytesAt } from "./custody.mjs";

export const executableAt = (target) => path.join(target, "ci-opt/examples", EXAMPLE);
function optimized(row) {
  assert.equal(row.fresh, false);
  assert.equal(row.profile.opt_level, "3");
  for (const name of ["test", "debug_assertions", "overflow_checks"])
    assert.equal(row.profile[name], false);
}
export function validateBuild(raw, source, target, role) {
  assert(ROLES.includes(role));
  assert.equal(raw.status, 0);
  assert.equal(raw.signal, null);
  assert.equal(raw.error, null);
  const rows = raw.stdout
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  const ends = rows.filter((r) => r.reason === "build-finished");
  assert.equal(ends.length, 1);
  assert.equal(ends[0], rows.at(-1));
  assert.equal(ends[0].success, true);
  const examples = rows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === EXAMPLE,
  );
  assert.equal(examples.length, 1);
  const example = examples[0];
  optimized(example);
  assert.equal(example.manifest_path, `${source}/crates/vize_patina/Cargo.toml`);
  assert.equal(example.target.src_path, `${source}/crates/vize_patina/examples/${EXAMPLE}.rs`);
  assert.equal(example.package_id, `path+file://${source}/crates/vize_patina#0.474.0`);
  assert.deepEqual(example.target.kind, ["example"]);
  assert.deepEqual(example.features, ["retained-tsrx"]);
  assert.equal(example.executable, executableAt(target));
  assert.deepEqual(example.filenames, [example.executable]);
  const libraries = rows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === "vize_patina",
  );
  assert.equal(libraries.length, 1);
  const library = libraries[0];
  optimized(library);
  assert.equal(library.package_id, example.package_id);
  assert.equal(library.manifest_path, example.manifest_path);
  assert.equal(library.target.src_path, `${source}/crates/vize_patina/src/lib.rs`);
  assert.deepEqual(library.target.kind, ["lib"]);
  assert.deepEqual(library.features, ["retained-tsrx"]);
  assert.equal(library.executable, null);
  const dependencies = rows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === "smallvec",
  );
  assert.equal(dependencies.length, 1);
  const dependency = dependencies[0];
  optimized(dependency);
  assert.equal(dependency.package_id, PIN.smallvec.package_id);
  assert.deepEqual(dependency.features, PIN.smallvec.features[role]);
  assert.deepEqual(dependency.target.kind, ["lib"]);
  assert.equal(dependency.executable, null);
  assert.match(
    dependency.manifest_path,
    /^\/.*\/registry\/src\/[^/]+\/smallvec-1\.16\.3\/Cargo\.toml$/u,
  );
  assert.equal(
    dependency.target.src_path,
    path.join(path.dirname(dependency.manifest_path), "src/lib.rs"),
  );
  const lines = raw.stderr
    .split(/\r?\n/u)
    .filter(
      (line) => line.includes("--crate-name markup_reuse_observer ") && line.includes("rustc"),
    );
  assert.equal(lines.length, 1);
  const rustc = lines[0];
  for (const flag of ["-C opt-level=3", "-C lto=thin", "-C codegen-units=16"])
    assert(rustc.includes(flag));
  assert(
    !/--cfg[ =]+markup_reuse_instrumented|strip=symbols|profile-use|profile-generate/u.test(rustc),
  );
  return { example, library, dependency, rustc };
}
// Before metadata admission: preserve the fixed target's real bytes, even if
// Cargo returns a failed or refused receipt. They receive no executable credit.
export function retainCandidate(target, out, role) {
  assert(ROLES.includes(role));
  const file = executableAt(target);
  if (!existsSync(file)) return null;
  const original = receipt(file),
    copy = path.join(out, `${role}-Cargo-executable-copy.elf`),
    retained = path.join(out, `${role}-normal.elf`);
  for (const dest of [copy, retained]) {
    copyFileSync(file, dest, 1);
    chmodSync(dest, 0o555);
    assert.deepEqual({ ...receipt(dest), file }, original);
  }
  return { original, copy: receipt(copy), retained: receipt(retained), metadata_validated: false };
}
export function validateRuntime(images) {
  assert(images);
  for (const row of [images.original, images.copy, images.retained])
    assert.deepEqual(receipt(row.file), row);
  assert.equal(images.original.sha256, images.copy.sha256);
  assert.equal(images.original.sha256, images.retained.sha256);
  const fd = openSync(images.retained.file, "r"),
    header = Buffer.alloc(64);
  try {
    assert.equal(readSync(fd, header, 0, 64, 0), 64);
  } finally {
    closeSync(fd);
  }
  assert.deepEqual([...header.subarray(0, 6)], [127, 69, 76, 70, 2, 1]);
  assert.equal(header.readUInt16LE(18), 62, "actual native x86_64 ELF required");
}
export function requireImageBinding(variant, role, target, out) {
  assert(ROLES.includes(role));
  assert.equal(variant.role, role);
  assert.deepEqual(variant.source, PIN[role]);
  assert.equal(variant.images.original.file, executableAt(target));
  assert.equal(variant.images.copy.file, path.join(out, `${role}-Cargo-executable-copy.elf`));
  assert.equal(variant.images.retained.file, path.join(out, `${role}-normal.elf`));
}
export function requireBuildCensus(manifest) {
  assert.deepEqual(Object.keys(manifest.variants), ROLES);
  assert.equal(manifest.attempts.length, 2);
  for (const [i, role] of ROLES.entries()) {
    const row = manifest.attempts[i];
    assert.equal(row.role, role);
    assert.equal(row.builds, 1);
    assert.equal(row.status, "validated");
    assert.equal(manifest.variants[role].metadata_validated, true);
    assert.equal(manifest.variants[role].images.metadata_validated, true);
  }
  const builds = manifest.commands.filter((r) => r.label.startsWith("build-"));
  assert.deepEqual(
    builds.map((r) => r.label),
    ["build-base-normal", "build-head-normal"],
  );
  for (const row of builds) {
    assert.equal(row.status, 0);
    assert.equal(row.signal, null);
    assert.equal(row.error, null);
  }
}
export function dependencySource(source, dependency) {
  const lock = bytesAt(source, "Cargo.lock").toString("utf8");
  const stanzas = lock.split("[[package]]").filter((s) => /^name = "smallvec"$/mu.test(s));
  assert.equal(stanzas.length, 1);
  assert(/^version = "1\.16\.3"$/mu.test(stanzas[0]));
  const expected = stanzas[0].match(/^checksum = "([a-f0-9]{64})"$/mu);
  assert(expected);
  const root = path.dirname(dependency.manifest_path),
    checksum = JSON.parse(bytesAt(root, ".cargo-checksum.json"));
  assert.equal(checksum.package, expected[1]);
  const files = Object.entries(checksum.files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, digest]) => {
      bytesAt(root, file);
      const row = receipt(path.join(root, file));
      assert.equal(row.sha256, digest);
      return row;
    });
  assert(files.some((r) => r.file === dependency.target.src_path));
  assert(files.some((r) => r.file === dependency.manifest_path));
  return {
    package_id: dependency.package_id,
    features: dependency.features,
    checksum: receipt(path.join(root, ".cargo-checksum.json")),
    files,
  };
}
