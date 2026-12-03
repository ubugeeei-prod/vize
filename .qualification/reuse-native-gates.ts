/** Two untimed version calls; source-owned GLIBC inspection performs no CLI launch. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { invoke } from "./transactional-invoke.ts";
import { object } from "./schema.ts";
import { PRODUCER, readReusedRecords } from "./reuse-producer.ts";
import { sides, sha } from "./types.ts";

const root = path.resolve("evidence/native-gates");
const versionStdout = "vize 0.474.0\n";
export function readNativeGates(): void {
  const value: unknown = JSON.parse(readFileSync(path.join(root, "complete.json"), "utf8"));
  assert(object(value) && object(value.sides));
  assert.equal(value.producerZipSha256, PRODUCER.zipSha256);
  assert.equal(value.nativeVersionCalls, 2);
  assert.deepEqual(Object.keys(value.sides).sort(), [...sides].sort());
  const records = readReusedRecords();
  for (const side of sides) {
    const row: unknown = value.sides[side];
    assert(object(row));
    assert.equal(row.source, records[side].source);
    assert.equal(row.sha256, records[side].cli.sha256);
    assert.equal(row.cli, records[side].cli.path);
    assert.equal(row.versionReceipt, path.join(root, side, "version/invocation.json"));
    assert.equal(row.glibcReceipt, path.join(root, side, "glibc/invocation.json"));
    for (const lane of ["glibc", "version"]) {
      const owner = path.join(root, side, lane);
      const receipt: unknown = JSON.parse(
        readFileSync(path.join(owner, "invocation.json"), "utf8"),
      );
      assert(object(receipt) && object(receipt.child) && object(receipt.command));
      assert.deepEqual(receipt.child, { status: 0, signal: null, error: null });
      const stdout = readFileSync(path.join(owner, "stdout.bin")),
        stderr = readFileSync(path.join(owner, "stderr.bin"));
      assert.equal(sha(stdout), receipt.stdoutSha256);
      assert.equal(sha(stderr), receipt.stderrSha256);
      if (lane === "version") {
        assert.equal(receipt.command.executable, records[side].cli.path);
        assert.deepEqual(receipt.command.args, ["--version"]);
        assert.equal(stdout.toString("utf8"), versionStdout);
        assert.equal(stderr.length, 0);
      } else {
        assert.equal(receipt.command.executable, process.execPath);
        assert.deepEqual(receipt.command.args, [
          path.resolve(side, "tools/ci/commands/github/verify-glibc-symbols.ts"),
          records[side].cli.path,
        ]);
      }
    }
  }
}
export async function runNativeGates(): Promise<void> {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(existsSync(root), false, "new native-gate owner");
  mkdirSync(root, { recursive: true });
  const records = readReusedRecords();
  const rows: Record<string, unknown> = {};
  for (const side of sides) {
    const checker = path.resolve(side, "tools/ci/commands/github/verify-glibc-symbols.ts");
    const checkerGit = execFileSync("git", [
      "-C",
      side,
      "show",
      "HEAD:tools/ci/commands/github/verify-glibc-symbols.ts",
    ]);
    assert.equal(sha(readFileSync(checker)), sha(checkerGit));
    const env = observationEnvironment(1);
    env.GOMAXPROCS = "8";
    const glibc = await invoke({
      binary: process.execPath,
      args: [checker, records[side].cli.path],
      cwd: path.resolve(side),
      env,
      owner: path.join(root, side, "glibc"),
      validate(sample) {
        assert.equal(sample.packet.status, 0);
      },
    });
    assert.equal(glibc.packet.status, 0);
    const version = await invoke({
      binary: records[side].cli.path,
      args: ["--version"],
      cwd: path.resolve(side),
      env,
      owner: path.join(root, side, "version"),
      validate(sample) {
        assert.deepEqual(sample.packet, { status: 0, stdout: versionStdout, stderr: "" });
      },
    });
    assert.deepEqual(version.packet, { status: 0, stdout: versionStdout, stderr: "" });
    rows[side] = {
      source: records[side].source,
      sha256: records[side].cli.sha256,
      cli: records[side].cli.path,
      checkerSha256: sha(checkerGit),
      versionReceipt: version.receipt,
      glibcReceipt: glibc.receipt,
    };
  }
  writeFileSync(
    path.join(root, "complete.json"),
    `${JSON.stringify(
      {
        producerZipSha256: PRODUCER.zipSha256,
        nativeVersionCalls: 2,
        newRustBuilds: 0,
        newZigBuilds: 0,
        metricsAuthority: "compatibility/integrity only; excluded from shipping latency",
        sides: rows,
      },
      null,
      2,
    )}\n`,
  );
  readNativeGates();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await runNativeGates();
