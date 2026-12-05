import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openSync, closeSync, readFileSync, writeFileSync, readdirSync, fsyncSync, existsSync } from "node:fs";
import path from "node:path";
import { OVERLAY, FROZEN_OVERLAY, validateOverlay, assertRuntimeIdentity } from "./contract.mjs";
import { fileBytes,receipt,hash } from "./files.mjs";
export { fileBytes,hash } from "./files.mjs";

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
export function overlaySource(owner,name) { assert(OVERLAYS.includes(name));return path.join(owner,"fixtures/original24",name); }
export function save(file, value) { writeFileSync(file, JSON.stringify(value, null, 2) + "\n"); }
export function executor(evidence, manifest, persist) {
  return (label, executable, args, cwd, env, timeout = 120000, expected = [0], readOutput = true) => {
    assert.match(label, /^[a-z0-9_-]+$/u);
    const stdout = path.join(evidence, `${label}.stdout`), stderr = path.join(evidence, `${label}.stderr`);
    const out = openSync(stdout, "wx"), err = openSync(stderr, "wx");
    const record = { label, executable, args, cwd, started_at: new Date().toISOString(), stdout, stderr, status: null, signal: null, error: null };
    manifest.command_count++; appendJournal(evidence,{phase:"start",...record});
    let result;
    try { result = spawnSync(executable, args, { cwd, env, stdio: ["ignore", out, err], timeout, killSignal: "SIGKILL" }); }
    catch (error) { record.error = String(error); throw error; }
    finally { closeSync(out); closeSync(err); record.ended_at = new Date().toISOString(); if (result) { record.status = result.status; record.signal = result.signal; record.error = result.error?.message ?? null; record.child_pid=result.pid??null; } const outReceipt=receipt(stdout),errReceipt=receipt(stderr);record.stdout_bytes=outReceipt.bytes;record.stdout_sha256=outReceipt.sha256;record.stderr_bytes=errReceipt.bytes;record.stderr_sha256=errReceipt.sha256;manifest.last_command=record;appendJournal(evidence,{phase:"end",...record}); if (record.error || record.signal || !expected.includes(record.status)) persist(); }
    assert.ifError(result.error); assert.equal(result.signal, null); assert(expected.includes(result.status), `${label}: native failure retained`);
    return { stdout: readOutput ? readFileSync(stdout, "utf8") : undefined, stderr: readOutput ? readFileSync(stderr, "utf8") : undefined, status: result.status, signal: result.signal };
  };
}
const STORAGE_OWNER = "crates/vize_patina/src/markup/batch/storage.rs";
const COMMON_OWNERS = Object.freeze(["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "crates/vize_patina/Cargo.toml", "crates/vize_patina/src/markup/batch.rs", "crates/vize_patina/src/markup/rule.rs", "tools/benchmarks/crates/davinci_harness/src/alloc.rs"]);
export const F308_CHANGED_OWNERS=Object.freeze([
"crates/vize_patina/src/context/helpers.rs","crates/vize_patina/src/context/helpers/entries_tests.rs","crates/vize_patina/src/linter/engine/jsx.rs","crates/vize_patina/src/linter/engine/markup.rs","crates/vize_patina/src/linter/engine/tsrx.rs","crates/vize_patina/src/linter/engine/tsrx/prepared.rs","crates/vize_patina/src/markup/batch.rs","crates/vize_patina/src/markup/batch/tests/reuse/storage.rs","crates/vize_patina/src/markup/batch/tests/reuse/storage/cache.rs"]);
const HEAD_ONLY_OWNERS=Object.freeze([STORAGE_OWNER,"crates/vize_patina/src/context/helpers/entries_tests.rs","crates/vize_patina/src/markup/batch/tests/reuse/storage/cache.rs"]);
export const SOURCE_OWNERS = Object.freeze({
  driver: COMMON_OWNERS,
  base: COMMON_OWNERS,
  head: Object.freeze([...new Set([...COMMON_OWNERS, STORAGE_OWNER,...F308_CHANGED_OWNERS])]),
});
export function sourceCustody(run, root, sha, label, overlay, expectedTree, ownerRole) {
  assert(Object.hasOwn(SOURCE_OWNERS, ownerRole), "explicit immutable source owner role required");
  const owners = SOURCE_OWNERS[ownerRole];
  const absentOwners = ownerRole === "head" ? [] : [...HEAD_ONLY_OWNERS];
  for (const file of absentOwners) assert(!existsSync(path.join(root, file)), `unexpected owner for ${ownerRole}: ${file}`);
  const git = (suffix, args) => run(`${label}-${suffix}`, "git", ["-C", root, ...args], root, process.env).stdout.trim();
  assert.equal(git("head", ["rev-parse", "HEAD"]), sha);
  const tree = git("tree", ["rev-parse", "HEAD^{tree}"]); if (expectedTree) assert.equal(tree, expectedTree);
  assert.equal(git("staged",["diff","--cached","--name-only"]),"");
  for(const row of git("index-flags",["ls-files","-v","-z"]).split("\0").filter(Boolean))assert.equal(row[0],"H","unreviewed assume/skip index bit");
  assert.equal(git("tracked", ["diff", "HEAD", "--name-only"]), "");
  const untracked = git("untracked", ["ls-files", "--others"]).split("\n").filter(Boolean).sort();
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
  const all_rust_cargo=trackedRustBodies(root,git("all-rust-tree",["ls-tree","-r","-z","HEAD"]),ownerRole==="driver");
  return { root, sha, tree, overlay, owner_role: ownerRole, owning_files: [...owners], absent_owners: absentOwners, physical,all_rust_cargo };
}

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


function appendJournal(evidence,row){const fd=openSync(path.join(evidence,"commands.jsonl"),"a",0o600);try{writeFileSync(fd,JSON.stringify(row)+"\n");fsyncSync(fd);}finally{closeSync(fd);}}
export function trackedRustBodies(root,listing,driver=false){return listing.split("\0").filter(Boolean).map(line=>{const row=line.match(/^(\d+) (blob|commit) ([a-f0-9]{40})\t(.+)$/su);assert(row);return {mode:row[1],kind:row[2],blob:row[3],file:row[4]};}).filter(row=>row.file.endsWith(".rs")||/(?:^|\/)Cargo\.(?:toml|lock)$/u.test(row.file)||row.file.startsWith(".cargo/")||(driver&&row.file.startsWith("tools/benchmarks/observers/callback_constructor/"))).map(row=>{assert.equal(row.kind,"blob");assert(["100644","100755"].includes(row.mode));const bytes=fileBytes(path.join(root,row.file));assert.equal(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),row.blob,`physical owning source ${row.file}`);return {...row,bytes:bytes.length,sha256:hash(bytes)};});}
