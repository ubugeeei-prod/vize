/** Transport refusal controls; every subprocess below is an ordinary Node fixture, never a product. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { afterCaptureBoundaries } from "../../tools/support/compat/github/capture-callable-props-boundaries.ts";
import {
  decodeUtf8,
  fileIdentity,
} from "../../tools/support/compat/github/capture-callable-props-source.ts";
import {
  observeSnapshot,
  finalizeOwnerObservations,
  retainFile,
  retainUnitCaptures,
} from "../../tools/support/compat/github/capture-callable-props-packets.ts";
import type { SnapshotObservation } from "../../tools/support/compat/github/capture-callable-props-packets.ts";
import {
  captureDeadline,
  captureOwnedCommand,
  decodeSavedStdout,
} from "../../tools/support/compat/github/capture-callable-props-process.ts";
import { captureCallableProps } from "../../tools/support/compat/github/capture-callable-props-snapshots.ts";
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
function temporary(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "callable-transport-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const write = (file: string, value: string | Uint8Array) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
};

test("caller absolute deadlines are required and cannot mint a late fresh15minutes", () => {
  assert.throws(() => captureDeadline(Number.NaN));
  assert.throws(() => captureDeadline(Date.now() - 1));
  const caller = Date.now() + 60_000,
    budget = captureDeadline(caller);
  assert.equal(budget.epochMs, caller);
  assert.ok(budget.remainingMs() <= 60_000 && budget.remainingMs() > 59_000);
  assert.ok(captureDeadline(Date.now() + 9_000_000).remainingMs() <= 900_000);
});
test("missing or expired caller authority refuses before filesystem preparation", async (t) => {
  const root = temporary(t),
    previous = process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS;
  try {
    for (const value of [undefined, String(Date.now() - 1)]) {
      if (value === undefined) delete process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS;
      else process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS = value;
      await assert.rejects(
        captureCallableProps(
          path.join(root, "missing-checkout"),
          path.join(root, "missing-evidence"),
          "typechecker",
          "0".repeat(40),
        ),
        /caller-deadline-required/u,
      );
      assert.deepEqual(fs.readdirSync(root), []);
    }
  } finally {
    if (previous === undefined) delete process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS;
    else process.env.VIZE_CALLABLE_PROPS_DEADLINE_MS = previous;
  }
});
test(
  "FD preparation cannot restart the payload endpoint or launch into archive reserve",
  { skip: process.platform !== "linux" },
  async (t) => {
    const root = temporary(t),
      originalOpen = fs.openSync,
      directory = path.join(root, "prep-stall"),
      marker = path.join(root, "forbidden-launch");
    fs.openSync = (file, flags, mode) => {
      const fd = originalOpen(file, flags, mode);
      if (file === path.join(directory, "stderr.bin"))
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
      return fd;
    };
    try {
      const observation = await captureOwnedCommand({
        command: process.execPath,
        args: ["-e", "require('node:fs').writeFileSync(process.argv[1],'launched')", marker],
        seconds: 5,
        cwd: root,
        directory,
        env: process.env,
        deadline: captureDeadline(Date.now() + 7_200),
      });
      assert.equal(observation.receipt.launchAttempted, false);
      assert.equal(observation.receipt.pid, null);
      assert.equal(observation.receipt.primaryStatusSaved, true);
      assert.equal(observation.receipt.spawnError, "admission-refused");
      assert.ok(
        observation.receipt.errors.some((row) => row.code === "payload-deadline-before-spawn"),
      );
      assert.equal(fs.existsSync(marker), false);
      assert.ok(fs.existsSync(path.join(directory, "direct-status.json")));
      assert.ok(fs.existsSync(observation.stdoutPath));
      assert.ok(fs.existsSync(observation.stderrPath));
      assert.throws(() => decodeSavedStdout(observation));
    } finally {
      fs.openSync = originalOpen;
    }
  },
);
test("malformed UTF8 in an unused Cargo field refuses only after raw bytes are retained", (t) => {
  const root = temporary(t),
    source = path.join(root, "cargo.jsonl"),
    retained = path.join(root, "raw/cargo.jsonl");
  const bytes = Buffer.concat([
    Buffer.from('{"unused":"'),
    Buffer.from([0xff]),
    Buffer.from('"}\n'),
  ]);
  write(source, bytes);
  const identity = retainFile(source, retained);
  assert.deepEqual(fs.readFileSync(retained), bytes);
  assert.equal(identity.sha256, hash(bytes));
  assert.throws(() => decodeUtf8(fs.readFileSync(retained)), /invalid-utf8/u);
});
test("a malformed first pending snapshot cannot erase its raw bytes or the next eligible output", (t) => {
  const root = temporary(t),
    output = path.join(root, "evidence"),
    before = "---\nsource: unit.rs\nexpression: code\n---\ncomplete old code\n";
  const targets = ["snapshots/first.snap", "snapshots/second.snap"].map((file) => {
    write(path.join(root, file), before);
    return { path: file, bytes: Buffer.byteLength(before), sha256: hash(before) };
  });
  const malformed = Buffer.concat([
    Buffer.from("---\nsource: unit.rs\n---\n"),
    Buffer.from([0xff]),
  ]);
  write(path.join(root, targets[0]!.path + ".new"), malformed);
  write(path.join(root, targets[1]!.path + ".new"), before.replace("old", "new"));
  const outcomes = targets.map((target) => {
    try {
      return observeSnapshot(root, output, target, false).observed;
    } catch {
      return false;
    }
  });
  assert.deepEqual(outcomes, [false, true]);
  assert.deepEqual(
    fs.readFileSync(path.join(output, "observations", targets[0]!.path + ".new")),
    malformed,
  );
  assert.equal(fs.readFileSync(path.join(root, targets[0]!.path), "utf8"), before);
});
test("an invalid first pending output refuses a later unchanged reference while retaining valid fresh bytes", (t) => {
  const root = temporary(t),
    output = path.join(root, "evidence");
  const before = "---\nsource: unit.rs\nexpression: code\n---\ncomplete old code\n";
  const targets = ["first", "unchanged", "fresh"].map((name) => {
    const file = `snapshots/${name}.snap`;
    write(path.join(root, file), before);
    return { path: file, bytes: Buffer.byteLength(before), sha256: hash(before) };
  });
  const malformed = Buffer.concat([
    Buffer.from("---\nsource: unit.rs\n---\n"),
    Buffer.from([0xff]),
  ]);
  write(path.join(root, targets[0]!.path + ".new"), malformed);
  write(path.join(root, targets[2]!.path + ".new"), before.replace("old", "fresh"));
  const failures: string[] = [];
  const rows: SnapshotObservation[] = targets.map((target) => {
    try {
      return observeSnapshot(root, output, target, true);
    } catch {
      failures.push("invalid-output");
      return {
        path: target.path,
        origin: "invalid-or-unconfirmed-output",
        identity: null,
        drift: true,
        observed: false,
      };
    }
  });
  assert.equal(rows[1]!.observed, true);
  const final = finalizeOwnerObservations(rows, true, failures);
  assert.equal(final.completeOwner, false);
  assert.equal(final.observations[1]!.origin, "unobserved-reference");
  assert.equal(final.observations[1]!.observed, false);
  assert.equal(final.observations[1]!.identity, null);
  assert.equal(final.observations[2]!.observed, true);
  assert.equal(final.observations[2]!.origin, "generated-pending-snapshot");
  assert.equal(final.observations[2]!.drift, true);
  assert.deepEqual(
    fs.readFileSync(path.join(output, "observations", targets[0]!.path + ".new")),
    malformed,
  );
  assert.equal(
    finalizeOwnerObservations([rows[1]!], true, ["unplanned-new-snapshot"]).observations[0]!
      .observed,
    false,
  );
});
test("all eligible unit packets are copied before the first decode or schema failure", (t) => {
  const root = temporary(t),
    directory = path.join(root, "units"),
    destination = path.join(root, "retained");
  const names = ["a".repeat(64) + "-1.json", "b".repeat(64) + "-1.json"];
  write(path.join(directory, names[0]!), Buffer.from([0xff]));
  write(path.join(directory, names[1]!), '{"completeRawFixture":true}');
  assert.throws(() =>
    retainUnitCaptures({
      directory,
      before: [],
      destination,
      expectedCount: 2,
      productSource: "0".repeat(40),
      eventSha: "0".repeat(40),
      binarySha256: "0".repeat(64),
      unitSha256: "0".repeat(64),
      captureSha256: "0".repeat(64),
    }),
  );
  assert.deepEqual(fs.readdirSync(destination).sort(), names);
  assert.deepEqual(fs.readFileSync(path.join(destination, names[0]!)), Buffer.from([0xff]));
});
test("finally-boundaries report independent metadata/binary failures and refuse unknown groups", (t) => {
  const root = temporary(t),
    binary = path.join(root, "binary"),
    metadata = path.join(root, "cargo.jsonl");
  write(binary, "before");
  write(metadata, "before");
  const originalBinary = fileIdentity(binary),
    originalMetadata = fileIdentity(metadata);
  write(binary, "changed binary");
  write(metadata, "changed metadata");
  const options = {
    root,
    evidence: root,
    source: "0".repeat(40),
    before: null,
    metadata: originalMetadata,
    node: null,
    selected: new Map([["fixture", { binary, identity: originalBinary }]]),
    provider: null,
    stableGroups: true,
  };
  const result = afterCaptureBoundaries(options);
  assert.ok(result.failures.includes("cargo-metadata-changed"));
  assert.ok(result.failures.includes("binary-changed-during-capture"));
  assert.equal(result.metadata?.sha256, hash("changed metadata"));
  const refused = afterCaptureBoundaries({
    ...options,
    root: "/unreadable-fixture",
    stableGroups: false,
  });
  assert.deepEqual(refused.failures, ["after-boundary-refused-active-or-unknown-group"]);
  assert.equal(refused.after, null);
});
test(
  "exit0 with an initially live descendant remains incomplete after successful cleanup",
  { skip: process.platform !== "linux" },
  async (t) => {
    const root = temporary(t);
    const observation = await captureOwnedCommand({
      command: process.execPath,
      args: [
        "-e",
        "require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});process.exit(0)",
      ],
      seconds: 5,
      cwd: root,
      directory: path.join(root, "owned-orphan"),
      env: process.env,
      deadline: captureDeadline(Date.now() + 30_000),
    });
    assert.equal(observation.receipt.status, 0);
    assert.notEqual(observation.receipt.initialGroupState, "absent");
    assert.equal(observation.receipt.groupRemained, true);
    assert.ok(fs.existsSync(path.join(root, "owned-orphan/direct-status.json")));
    assert.throws(() => decodeSavedStdout(observation));
  },
);
test(
  "unknown EPERM probes cannot erase direct status or qualify undecidable raw writers",
  { skip: process.platform !== "linux" },
  async (t) => {
    const root = temporary(t),
      originalKill = process.kill;
    process.kill = (pid, signal) => {
      if (signal === 0) {
        const error = new Error("unit EPERM");
        Object.assign(error, { code: "EPERM" });
        throw error;
      }
      return originalKill(pid, signal);
    };
    try {
      const observation = await captureOwnedCommand({
        command: process.execPath,
        args: ["-e", "process.exit(0)"],
        seconds: 5,
        cwd: root,
        directory: path.join(root, "unknown-group"),
        env: process.env,
        deadline: captureDeadline(Date.now() + 30_000),
      });
      assert.ok(observation.receipt.primaryStatusSaved);
      assert.equal(observation.receipt.rawStable, false);
      assert.equal(observation.receipt.groupState, "unknown");
      assert.ok(fs.existsSync(path.join(root, "unknown-group/direct-status.json")));
      assert.throws(() => decodeSavedStdout(observation));
    } finally {
      process.kill = originalKill;
    }
  },
);
