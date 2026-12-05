// Intrinsic path custody precedes successful Cargo/profile/terminal admission.
// The fixed --target/--example recipe has one exact output in each fresh target;
// untrusted Cargo JSON never chooses bytes to copy. Retention grants no execution.
import assert from "node:assert/strict";
import { chmodSync, constants, copyFileSync, existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { EXAMPLE, TARGETS, ARCHES, MODES, ROLES } from "./catalog.mjs";
import { receipt } from "./files.mjs";

export function producerPath(attempt) {
  assert(
    ROLES.includes(attempt.role) && ARCHES.includes(attempt.arch) && MODES.includes(attempt.mode),
  );
  assert.equal(attempt.id, `${attempt.role}-${attempt.arch}-${attempt.mode}`);
  assert(path.isAbsolute(attempt.target_root));
  assert.equal(path.normalize(attempt.target_root), attempt.target_root);
  return path.join(attempt.target_root, TARGETS[attempt.arch].triple, "ci-opt/examples", EXAMPLE);
}

export function retainProducer(attempt, evidence) {
  const file = producerPath(attempt);
  let stat;
  try {
    stat = lstatSync(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  assert(stat.isFile() && !stat.isSymbolicLink(), "producer must be a real regular file");
  assert.equal(
    realpathSync(attempt.target_root),
    attempt.target_root,
    "canonical fresh target required",
  );
  assert.equal(realpathSync(file), file, "producer cannot redirect outside its exact fresh target");
  assert.equal(realpathSync(evidence), evidence);
  const destination = path.join(evidence, `${attempt.id}.elf`);
  assert(!existsSync(destination), "never replace producer custody");
  const original = receipt(file);
  copyFileSync(file, destination, constants.COPYFILE_EXCL);
  chmodSync(destination, 0o555);
  const retained = receipt(destination);
  assert.equal(retained.bytes, original.bytes);
  assert.equal(retained.sha256, original.sha256);
  return {
    original,
    retained,
    metadata_validated: false,
    qualification: "unvalidated; no execution/measurement credit",
  };
}

export function guardProducer(attempt, evidence) {
  const row = attempt.producer;
  if (!row) return;
  assert.equal(row.original.file, producerPath(attempt));
  assert.equal(row.retained.file, path.join(evidence, `${attempt.id}.elf`));
  assert.deepEqual(receipt(row.original.file), row.original);
  assert.deepEqual(receipt(row.retained.file), row.retained);
  assert.equal(row.metadata_validated, false, "retention never grants Cargo admission");
}

export function buildWithRetention({ run, attempt, cwd, env, timeout, evidence, persist }) {
  assert.equal(attempt.status, "started");
  let built, failure;
  try {
    built = run(`build-${attempt.id}`, "cargo", attempt.args, cwd, env, timeout);
  } catch (error) {
    failure = error;
  }
  attempt.status = failure ? "failed-command" : "command-succeeded-pending-validation";
  if (failure) attempt.error = String(failure);
  try {
    attempt.producer = retainProducer(attempt, evidence);
    if (!failure)
      assert(attempt.producer, "successful Cargo has no owned exact fresh-target producer");
  } catch (error) {
    attempt.retention_error = String(error);
    if (!failure) {
      failure = error;
      attempt.status = "failed-retention";
    }
  }
  persist();
  if (failure) throw failure;
  return { built, producer: attempt.producer };
}
