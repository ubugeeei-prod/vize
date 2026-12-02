import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";

test("command output retains exact UTF-8 bytes and exit metadata", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-valid-"));
  const records: CommandEvidence[] = [];
  try {
    const result = retainedCommand(out, "valid", [process.execPath, "-e", 'process.stdout.write("雪😀"); process.stderr.write("stderr");'], { cwd: out, env: process.env }, (row) => records.push(row));
    assert.equal(result.status, 0); assert.equal(result.stdout, "雪😀"); assert.equal(result.stderr, "stderr");
    assert.equal(records.length, 1);
    assert.deepEqual(readFileSync(join(out, "valid.stdout.bin")), Buffer.from("雪😀"));
    assert.deepEqual(readFileSync(join(out, "valid.stderr.bin")), Buffer.from("stderr"));
  } finally { rmSync(out, { recursive: true }); }
});

test("malformed child bytes fail only after raw output and nonzero status are retained", () => {
  const out = mkdtempSync(join(tmpdir(), "patina-command-invalid-"));
  const records: CommandEvidence[] = [];
  try {
    assert.throws(() => retainedCommand(out, "malformed", [process.execPath, "-e", 'process.stdout.write(Uint8Array.from([255])); process.stderr.write("raw"); process.exitCode=17;'], { cwd: out, env: process.env }, (row) => records.push(row)), TypeError);
    assert.equal(records.length, 1);
    const row = records[0]; assert(row);
    assert.equal(row.status, 17); assert.equal(row.signal, null); assert.equal(row.error, null);
    assert.deepEqual(readFileSync(join(out, "malformed.stdout.bin")), Buffer.from([255]));
    assert.deepEqual(readFileSync(join(out, "malformed.stderr.bin")), Buffer.from("raw"));
    assert.deepEqual(JSON.parse(readFileSync(join(out, "malformed.command.json"), "utf8")), row);
  } finally { rmSync(out, { recursive: true }); }
});

test("clean build targets reject existing directories instead of silently reusing them", () => {
  const root = mkdtempSync(join(tmpdir(), "patina-target-"));
  const target = join(root, "target");
  try {
    assertFreshTarget(target); mkdirSync(target); assert.throws(() => assertFreshTarget(target));
  } finally { rmSync(root, { recursive: true }); }
});
