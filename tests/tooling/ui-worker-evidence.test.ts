import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  retainWorkerExecution,
  retainWorkerRoster,
} from "../../npm/ui/scripts/source-quality/worker-evidence.ts";
import { processResultArgs } from "./support/program-path.ts";

const context = { argv: ["unchanged", "雪"], index: 2, total: 3 };
function directory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ui-worker-evidence-"));
}
function packet(root: string) {
  const entry = fs.readdirSync(root).find((name) => name.startsWith("shard-"));
  assert.ok(entry);
  const directory = path.join(root, entry);
  return {
    directory,
    data: JSON.parse(fs.readFileSync(path.join(directory, "result.json"), "utf8")),
  };
}
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

test("retains complete original decoded streams and actual worker exit identity", async () => {
  const root = directory();
  try {
    const operation = promisify(execFile)(
      process.execPath,
      processResultArgs({ stdout: "stdout\n雪\0", stderr: "unknown\n🌸\0" }),
    );
    const original = await operation;
    const value = await retainWorkerExecution(() => operation, context, root);
    assert.equal(value, original);
    const { directory: output, data } = packet(root);
    assert.equal(fs.readFileSync(path.join(output, "stdout.txt"), "utf8"), original.stdout);
    assert.equal(fs.readFileSync(path.join(output, "stderr.txt"), "utf8"), original.stderr);
    assert.equal(data.workerPid, operation.child.pid);
    assert.equal(data.resultExitCode, 0);
    assert.equal(data.resultSignalCode, null);
    // Attaching to a process that already exited cannot invent its exit event.
    assert.deepEqual(data.exitEvent, { observed: false, status: null, signal: null });
    assert.equal(data.streams.stdout.sha256, hash(original.stdout));
    assert.equal(data.streams.stderr.sha256, hash(original.stderr));
    assert.equal(data.corsaChildWaitStatus, null);
    assert.equal(data.rpcFrameEndpoints, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("records the real exit event without changing a rejected execFile object", async () => {
  const root = directory();
  let original: unknown;
  try {
    const operation = promisify(execFile)(
      process.execPath,
      processResultArgs({ stdout: "complete out", stderr: "complete error", status: 7 }),
    );
    void operation.catch((error: unknown) => {
      original = error;
    });
    await assert.rejects(
      retainWorkerExecution(() => operation, context, root),
      (error: unknown) => error === original,
    );
    const { data } = packet(root);
    assert.deepEqual(data.exitEvent, { observed: true, status: 7, signal: null });
    assert.equal(data.resultExitCode, 7);
    assert.equal(data.error.code, 7);
    assert.equal(data.streams.stderr.sha256, hash("complete error"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("retains actual terminating signal and original buffer-cap failure", async () => {
  for (const mode of ["signal", "buffer"] as const) {
    const root = directory();
    try {
      const launch = () => {
        const child = promisify(execFile)(
          process.execPath,
          processResultArgs(
            mode === "signal" ? { keepAlive: true } : { stderr: "雪🌸", stdout: "out" },
          ),
          { maxBuffer: mode === "signal" ? 1024 : 2 },
        );
        if (mode === "signal") child.child.once("spawn", () => child.child.kill("SIGTERM"));
        return child;
      };
      await assert.rejects(retainWorkerExecution(launch, context, root));
      const { data } = packet(root);
      if (mode === "signal") {
        assert.deepEqual(data.exitEvent, { observed: true, status: null, signal: "SIGTERM" });
        assert.equal(data.error.signal, "SIGTERM");
      } else {
        assert.equal(data.error.code, "ERR_CHILD_PROCESS_STDIO_MAXBUFFER");
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("disabled and unavailable storage preserve the original success and rejection", async () => {
  const root = directory();
  const blocked = path.join(root, "regular-file");
  fs.writeFileSync(blocked, "keep");
  try {
    const success = promisify(execFile)(
      process.execPath,
      processResultArgs({ stdout: "original" }),
    );
    assert.equal(
      retainWorkerExecution(() => success, context, ""),
      success,
    );
    assert.equal(await retainWorkerExecution(() => success, context, blocked), await success);
    const failure = promisify(execFile)(process.execPath, processResultArgs({ status: 9 }));
    let original: unknown;
    void failure.catch((error: unknown) => {
      original = error;
    });
    await assert.rejects(
      retainWorkerExecution(() => failure, context, blocked),
      (error: unknown) => error === original,
    );
    assert.equal(fs.readFileSync(blocked, "utf8"), "keep");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("worker roster retains every selected filename without rewriting prior evidence", () => {
  const root = directory();
  try {
    const files = ["/src/a.vue", "/src/雪🌸.vue"];
    retainWorkerRoster(files, context, root);
    retainWorkerRoster(["different"], context, root);
    const names = fs.readdirSync(root);
    assert.equal(names.length, 1);
    const data = JSON.parse(fs.readFileSync(path.join(root, names[0]), "utf8"));
    assert.deepEqual(data.files, files);
    assert.equal(data.workerPid, process.pid);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("spawn failure retains the actual missing PID and original error code", async () => {
  const root = directory();
  try {
    const operation = promisify(execFile)(path.join(root, "missing-executable"), []);
    let original: unknown;
    void operation.catch((error: unknown) => {
      original = error;
    });
    await assert.rejects(
      retainWorkerExecution(() => operation, context, root),
      (error: unknown) => error === original,
    );
    const { data } = packet(root);
    assert.equal(data.workerPid, null);
    assert.equal(data.exitEvent.observed, false);
    assert.equal(data.error.code, "ENOENT");
    assert.equal(data.resultSignalCode, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
