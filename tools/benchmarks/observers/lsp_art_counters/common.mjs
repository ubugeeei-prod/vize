import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";

export const PIN = JSON.parse(readFileSync(new URL("bindings.json", import.meta.url)));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const jsonBytes = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
export function boundedBytesReceipt(file, bytes) {
  assert(Buffer.isBuffer(bytes));
  return { path: file, bytes: bytes.length, sha256: sha(bytes) };
}
export function guestEnvironmentSha(env) {
  const rows = Object.entries(env).sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return sha(Buffer.from(rows.map(([key, value]) => {
    assert(key.length > 0 && typeof value === "string" && !key.includes("=") && !key.includes("\0") && !value.includes("\0"));
    return key + "=" + value + "\0";
  }).join("")));
}
export function validateWrapperInterpreter(receipt) {
  const pin = PIN.wrapper_interpreter;
  assert.equal(receipt.requested, "/bin/sh");
  assert.equal(receipt.path, pin.path);
  assert.equal(receipt.bytes, pin.bytes);
  assert.equal(receipt.sha256, pin.sha256);
  assert.equal(receipt.executable, true);
  assert(typeof receipt.symlink_target === "string" && receipt.symlink_target.length > 0);
  for (const value of [receipt.real_uid, receipt.effective_uid, receipt.real_gid, receipt.effective_gid])
    assert(Number.isSafeInteger(value) && value >= 0);
  assert.equal(receipt.real_uid, receipt.effective_uid);
  assert.equal(receipt.real_gid, receipt.effective_gid);
  assert.equal(receipt.launch_modes.length, 5);
  assert.deepEqual(receipt.launch_modes.map((row) => row.requested), [
    "/usr/bin/taskset", "/usr/bin/valgrind", "/usr/bin/valgrind.bin",
    "/usr/libexec/valgrind/callgrind-amd64-linux", "/bin/sh",
  ]);
  for (const row of receipt.launch_modes) {
    assert(path.isAbsolute(row.resolved));
    assert(Number.isInteger(row.mode) && row.mode >= 0 && row.mode <= 0o7777);
    assert.equal(row.mode & 0o6000, 0, "conditional shell authority assumes no privilege-changing launch image");
  }
}
// Expected observation only. Never pass this derived object to a guest spawn.
// Exact pinned dash + Ubuntu wrapper +3.22 cleanup naturally produce these five
// extras; the controller neither injects nor removes any actual variable.
export function expectedNativeEnvironment(controlled, wrapperCwd, interpreter) {
  validateWrapperInterpreter(interpreter);
  assert(path.isAbsolute(wrapperCwd));
  for (const key of ["LD_PRELOAD", "LD_LIBRARY_PATH", "GLIBCPP_FORCE_NEW", "GLIBCXX_FORCE_NEW", "PWD"])
    assert(!Object.hasOwn(controlled, key), "controlled inputs cannot hide a wrapper/interpreter override");
  return {
    ...controlled, PWD: wrapperCwd, LD_LIBRARY_PATH: "/usr/lib/debug",
    GLIBCPP_FORCE_NEW: "1", GLIBCXX_FORCE_NEW: "1", LD_PRELOAD: "",
  };
}
export function valgrindOptionPaths(controlled, wrapperCwd) {
  assert(path.isAbsolute(controlled.HOME));
  assert(path.isAbsolute(wrapperCwd));
  assert(!Object.hasOwn(controlled, "VALGRIND_OPTS"));
  return [...new Set([path.join(controlled.HOME, ".valgrindrc"), path.join(wrapperCwd, ".valgrindrc")])];
}
// Deliberately stricter than Valgrind's read/security policy: any directory
// entry refuses, even an empty file or dangling symlink. Never read its content.
export function assertOptionFileAbsent(file, onReceipt = () => {}) {
  assert(path.isAbsolute(file));
  let state;
  try {
    const st = lstatSync(file, { bigint: true });
    state = { path: file, absent: false, symlink: st.isSymbolicLink(),
      regular: st.isFile(), inode: st.ino.toString(), device: st.dev.toString(), bytes: st.size.toString() };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = { path: file, absent: true };
  }
  onReceipt(state);
  assert.equal(state.absent, true, "unreviewed default Valgrind option input: " + file);
  return state;
}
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
export function requireCliScope(scope) {
  assert.deepEqual(scope, {
    trace_children: false, counted_process: "root CLI PID only", include_all_root_threads: true,
    fork_child_cost_measured: false, Go_cost_measured: false, whole_process_tree_cost_measured: false,
    universal_transient_exec_custody_claim: false, production_environment_equivalence_claim: false,
  });
}
