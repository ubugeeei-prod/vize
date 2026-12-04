import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openSync, closeSync, readFileSync, writeFileSync, lstatSync, realpathSync, readdirSync, appendFileSync, existsSync } from "node:fs";
import path from "node:path";
import { OVERLAY, FROZEN_OVERLAY, validateOverlay, assertRuntimeIdentity } from "./contract.mjs";
import { SMALLVEC, validateSmallvecWorkspace } from "./dependency-contract.mjs";
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const VERSION_COMMANDS = Object.freeze([
  ["version-gcc", "gcc"],
  ["version-gxx", "g++"],
  ["version-objdump", "objdump"],
  ["version-nm", "nm"],
  ["version-readelf", "readelf"],
  ["version-time", "/usr/bin/time"],
].map((entry) => Object.freeze(entry)));

export const OVERLAYS = Object.keys(FROZEN_OVERLAY);
export const overlayDestination = (name) => name === "main.rs" ? OVERLAY : `crates/vize_patina/examples/${name}`;
export function save(file, value) { writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); }
export function executor(evidence, manifest, persist) {
  return (label, executable, args, cwd, env, timeout = 120000, expected = [0], readOutput = true) => {
    assert.match(label, /^[a-z0-9_-]+$/u);
    const stdout = path.join(evidence, `${label}.stdout`), stderr = path.join(evidence, `${label}.stderr`);
    const out = openSync(stdout, "wx"), err = openSync(stderr, "wx");
    const record = { label, executable, args, cwd, started_at: new Date().toISOString(), stdout, stderr, status: null, signal: null, error: null };
    manifest.command_count++; appendFileSync(path.join(evidence, "commands.jsonl"), JSON.stringify({ phase: "start", ...record }) + "\n");
    let result;
    try { result = spawnSync(executable, args, { cwd, env, stdio: ["ignore", out, err], timeout, killSignal: "SIGKILL" }); }
    catch (error) { record.error = String(error); throw error; }
    finally { closeSync(out); closeSync(err); record.ended_at = new Date().toISOString(); if (result) { record.status = result.status; record.signal = result.signal; record.error = result.error?.message ?? null; } appendFileSync(path.join(evidence, "commands.jsonl"), JSON.stringify({ phase: "end", ...record }) + "\n"); if (record.error || record.signal || !expected.includes(record.status)) persist(); }
    assert.ifError(result.error); assert.equal(result.signal, null); assert(expected.includes(result.status), `${label}: native failure retained`);
    return { stdout: readOutput ? readFileSync(stdout, "utf8") : undefined, stderr: readOutput ? readFileSync(stderr, "utf8") : undefined, status: result.status, signal: result.signal };
  };
}
const STORAGE_OWNER = "crates/vize_patina/src/markup/batch/storage.rs";
const COMMON_OWNERS = Object.freeze(["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/Cargo.toml", "crates/vize_patina/src/markup/batch.rs", "crates/vize_patina/src/markup/rule.rs", "tools/benchmarks/crates/davinci_harness/src/alloc.rs"]);
export const SOURCE_OWNERS = Object.freeze({
  driver: COMMON_OWNERS,
  base: COMMON_OWNERS,
  head: Object.freeze([...COMMON_OWNERS, STORAGE_OWNER]),
});
export function sourceCustody(run, root, sha, label, overlay, expectedTree, ownerRole) {
  assert(Object.hasOwn(SOURCE_OWNERS, ownerRole), "explicit immutable source owner role required");
  const owners = SOURCE_OWNERS[ownerRole];
  const absentOwners = ownerRole === "head" ? [] : [STORAGE_OWNER];
  for (const file of absentOwners) assert(!existsSync(path.join(root, file)), `unexpected owner for ${ownerRole}: ${file}`);
  const git = (suffix, args) => run(`${label}-${suffix}`, "git", ["-C", root, ...args], root, process.env).stdout.trim();
  assert.equal(git("head", ["rev-parse", "HEAD"]), sha);
  const tree = git("tree", ["rev-parse", "HEAD^{tree}"]); if (expectedTree) assert.equal(tree, expectedTree);
  assert.equal(git("tracked", ["diff", "HEAD", "--name-only"]), "");
  const untracked = git("untracked", ["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean).sort();
  assert.deepEqual(untracked, overlay ? OVERLAYS.map(overlayDestination).sort() : []);
  if (overlay) {
    const files = Object.fromEntries(OVERLAYS.map((name) => [name, readFileSync(path.join(root, overlayDestination(name)))])); validateOverlay(files);
  }
  const physical = owners.map((file, index) => {
    const location = path.join(root, file); const bytes = fileBytes(location);
    const expected = git(`blob-${index}`, ["rev-parse", `HEAD:${file}`]);
    assert.equal(git(`physical-${index}`, ["hash-object", "--no-filters", location]), expected);
    return { file, git_blob: expected, sha256: hash(bytes) };
  });
  return { root, sha, tree, overlay, owner_role: ownerRole, owning_files: [...owners], absent_owners: absentOwners, physical };
}
export function fileBytes(file) { assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink()); assert.equal(realpathSync(file), file); return readFileSync(file); }
export function variantCustody(variant, retained) { return assertRuntimeIdentity(variant, variant.executable, fileBytes(variant.executable), fileBytes(retained)); }
export function artifactBytes(directory, expected) {
  assert.deepEqual(readdirSync(directory).sort(), [...expected].sort());
  return Object.fromEntries(expected.map((name) => [name, fileBytes(path.join(directory, name))]));
}

export function assertNoAmbientCargoConfig(root, cargoHome) {
  const checked = [];
  for (let ancestor = path.dirname(root); ; ancestor = path.dirname(ancestor)) {
    for (const name of ["config", "config.toml"]) {
      const file = path.join(ancestor, ".cargo", name);
      assert(!existsSync(file), `unreviewed ancestor Cargo configuration: ${file}`); checked.push(file);
    }
    if (path.dirname(ancestor) === ancestor) break;
  }
  for (const name of ["config", "config.toml"]) {
    const file = path.join(cargoHome, name); assert(!existsSync(file), "isolated Cargo home must not change compiler recipe"); checked.push(file);
  }
  return checked;
}


export function smallvecSourceCustody(variant) {
  const { cargo_home, source_root, record } = variant.smallvec;
  validateSmallvecWorkspace(fileBytes(path.join(variant.source_root, "Cargo.toml")), fileBytes(path.join(variant.source_root, "Cargo.lock")), variant.role);
  const archive = path.join(cargo_home, "registry/cache", SMALLVEC.registry, `smallvec-${SMALLVEC.version}.crate`);
  const archiveBytes = fileBytes(archive); assert.equal(hash(archiveBytes), SMALLVEC.archive_sha256);
  assert.equal(record.manifest_path, path.join(source_root, "Cargo.toml"));
  const files = Object.entries(SMALLVEC.files).map(([file, expected]) => {
    const location = path.join(source_root, file), bytes = fileBytes(location); assert.equal(hash(bytes), expected);
    return { file, location, bytes: bytes.length, sha256: expected };
  });
  return { role: variant.role, source_sha: variant.sha, features: record.features, archive: { location: archive, bytes: archiveBytes.length, sha256: hash(archiveBytes) }, files };
}
export function retainedSmallvecCustody(directory, receipt) {
  const files = [{ file: "smallvec-1.16.3.crate", ...receipt.archive }, ...receipt.files];
  for (const item of files) {
    const bytes = fileBytes(path.join(directory, item.file)); assert.equal(bytes.length, item.bytes); assert.equal(hash(bytes), item.sha256);
  }
}
