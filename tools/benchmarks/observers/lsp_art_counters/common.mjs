import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";

export const PIN = JSON.parse(readFileSync(new URL("bindings.json", import.meta.url)));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const jsonBytes = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
export function plainFile(root, relative) {
  assert.equal(realpathSync(root), root);
  const file = path.resolve(root, relative);
  assert(file.startsWith(root + path.sep));
  const actual = lstatSync(file);
  assert(actual.isFile() && !actual.isSymbolicLink(), "physical regular file required: " + file);
  assert.equal(realpathSync(file), file, "no redirected parent directory");
  return readFileSync(file);
}
export function boundEntry(root, relative) {
  const expected = PIN.entries[relative];
  assert(expected, "unbound retained entry");
  const bytes = plainFile(root, relative);
  assert.equal(bytes.length, expected.bytes, relative);
  assert.equal(sha(bytes), expected.sha256, relative);
  return bytes;
}
export function validateMetadata(value) {
  const pin = PIN.artifact;
  assert.equal(value.id, pin.id);
  assert.equal(value.name, "lsp-virtual-warm-47438050896-1");
  assert.equal(value.size_in_bytes, pin.zip_bytes);
  assert.equal(value.digest, "sha256:" + pin.zip_sha256);
  assert.equal(value.expired, false);
  assert.equal(value.workflow_run.id, pin.run_id);
  assert.equal(value.workflow_run.head_sha, pin.producer);
}
export function validateArchive(bytes) {
  assert.equal(bytes.length, PIN.artifact.zip_bytes);
  assert.equal(sha(bytes), PIN.artifact.zip_sha256);
}
export function validateReceipts(root) {
  for (const role of ["base", "head"]) {
    const row = JSON.parse(boundEntry(root, role + "-build.json"));
    const relative = "binaries/" + role + "/virtual-warm-" + role;
    const bytes = boundEntry(root, relative);
    assert.equal(row.schema, "vize.lsp.virtual-warm.build");
    assert.equal(row.version, 1);
    assert.equal(row.source, PIN.source[role]);
    assert.equal(row.binarySha256, sha(bytes));
    assert.equal(row.binaryBytes, bytes.length);
    assert.equal(row.targetStartedEmpty, true);
    assert.deepEqual(row.command.slice(0, 7), ["cargo", "build", "--locked", "--profile", "ci-opt", "-p", "vize"]);
    assert.match(row.rustc, /^rustc 1\.100\.0 /u);
    assert.deepEqual(row.buildEnvironment, {});
    assert.equal(row.cargoArtifact.fresh, false);
    assert.equal(row.cargoArtifact.target.name, "vize");
    assert.equal(row.cargoArtifact.profile.opt_level, "3");
  }
  boundEntry(root, "binaries/native/tsc");
}
export function guestEnvironment(inherited, native) {
  const forbidden = /^(?:LD_|DYLD_|VALGRIND_|CALLGRIND_|CORSA_|RAYON_|VIZE_|GO(?:DEBUG|GC|MEMLIMIT|MAXPROCS|TRACEBACK|TMPDIR)$|RUSTFLAGS$|CARGO_ENCODED_RUSTFLAGS$)/u;
  for (const [name, value] of Object.entries(inherited))
    if (forbidden.test(name) && value) throw new Error("unreviewed guest override " + name);
  const allowed = /^(HOME|USER|LOGNAME|SHELL|PATH|LANG|LC_[A-Z_]+|TZ|TMPDIR|TMP|TEMP|NODE_OPTIONS)$/u;
  const env = Object.fromEntries(Object.entries(inherited).filter(([name]) => allowed.test(name)));
  return native ? { ...env, CORSA_PATH: native } : env;
}
export function requirePlan(plan) {
  assert.deepEqual(plan, PIN.plan);
  assert.deepEqual(plan.labels, ["base", "head"]);
  assert.equal(plan.input, "art");
  assert.equal(plan.warmup + plan.requests, 544);
  assert.equal(plan.tuples, 8);
}
