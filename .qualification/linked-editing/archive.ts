import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { asNumber, asRecord, readJson } from "../../tools/support/json-value.ts";
import { capture } from "./capture.ts";
import { save } from "./plan.ts";
import { observeDriver } from "./driver-custody.ts";

// This finalizer never signals a recorded PID. Only the live cb0 caller owns that authority.
const selectedRoot = process.env.VIZE_LINKED_ROOT;
assert(selectedRoot && path.isAbsolute(selectedRoot));
const root: string = selectedRoot;
assert.equal(fs.realpathSync(root), root);
const report: {
  state: string;
  errors: string[];
  files: unknown[];
  lateSignals: number;
  performanceQualified: boolean;
  workOutcome?: unknown;
} = { state: "HOLD", errors: [], files: [], lateSignals: 0, performanceQualified: false };
const explain = (error: unknown) =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);
let archiveDeadline: number | undefined;
try {
  const budget = asRecord(readJson(path.join(root, "budget.json")));
  const selectedDeadline = asNumber(budget.archiveDeadlineMs);
  assert.equal(asNumber(budget.workDeadlineMs) - asNumber(budget.startedMs), 80 * 60000);
  assert.equal(selectedDeadline - asNumber(budget.workDeadlineMs), 10 * 60000);
  assert.equal(String(selectedDeadline), process.env.VIZE_LINKED_ARCHIVE_DEADLINE_MS);
  assert(Number.isSafeInteger(selectedDeadline) && Date.now() < selectedDeadline);
  archiveDeadline = selectedDeadline;
  const outer = asRecord(readJson(path.join(root, "outer-result.json")));
  report.workOutcome = outer;
  assert.equal(outer.drained, true);
  assert(
    fs.existsSync(path.join(root, "work-complete.json")),
    "missing work completion grants no complete custody",
  );
} catch (error) {
  report.errors.push(explain(error));
}
if (archiveDeadline === undefined) {
  save(path.join(root, "archive-refusal.json"), report);
  throw new Error("invalid budget; no fallback traversal or upload completeness claim");
}
const buffer = Buffer.alloc(1024 * 1024);
const finalizeDeadline = Math.min(archiveDeadline - 3 * 60000, Date.now() + 7 * 60000);
const physical = (value: fs.BigIntStats) => ({
  dev: value.dev,
  ino: value.ino,
  mode: value.mode,
  size: value.size,
  mtimeNs: value.mtimeNs,
  ctimeNs: value.ctimeNs,
});
// Every capture directory/byte copy consumes the same declared finalization budget.
function copyCaptures(source: string, destination: string): void {
  assert(Date.now() + 20000 < finalizeDeadline, "capture copy reserve exhausted");
  const before = fs.lstatSync(source, { bigint: true });
  assert.equal(fs.realpathSync(source), source);
  if (before.isDirectory() && !before.isSymbolicLink()) {
    fs.mkdirSync(destination);
    for (const name of fs.readdirSync(source).sort())
      copyCaptures(path.join(source, name), path.join(destination, name));
  } else {
    assert(before.isFile() && !before.isSymbolicLink());
    const input = fs.openSync(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW),
      output = fs.openSync(destination, "wx", Number(before.mode) & 0o777);
    try {
      assert.deepEqual(physical(fs.fstatSync(input, { bigint: true })), physical(before));
      for (;;) {
        assert(Date.now() + 20000 < finalizeDeadline, "capture byte-copy reserve exhausted");
        const count = fs.readSync(input, buffer, 0, buffer.length, null);
        if (count === 0) break;
        fs.writeFileSync(output, buffer.subarray(0, count));
      }
      assert.deepEqual(physical(fs.fstatSync(input, { bigint: true })), physical(before));
    } finally {
      fs.closeSync(input);
      fs.closeSync(output);
    }
  }
  assert.deepEqual(physical(fs.lstatSync(source, { bigint: true })), physical(before));
}
try {
  const revision = process.env.DRIVER_SHA;
  assert(revision);
  await observeDriver({
    sourceRoot: fs.realpathSync(process.cwd()),
    evidence: path.join(root, "driver-custody"),
    label: "archive-before",
    revision,
    deadline: finalizeDeadline,
    env: process.env,
  });
  const source = path.resolve("../source/target/differential/lsp-sessions");
  if (fs.existsSync(source)) copyCaptures(source, path.join(root, "source-session-captures"));
} catch (error) {
  report.errors.push(explain(error));
}
function inventory(directory: string): void {
  for (const name of fs.readdirSync(directory).sort()) {
    assert(Date.now() + 20000 < finalizeDeadline, "archive inventory reserve exhausted");
    const file = path.join(directory, name),
      relative = path.relative(root, file),
      before = fs.lstatSync(file, { bigint: true });
    if (before.isDirectory() && !before.isSymbolicLink()) {
      inventory(file);
      continue;
    }
    assert(before.isFile() && !before.isSymbolicLink(), `unowned nonregular evidence ${relative}`);
    const digest = createHash("sha256"),
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      assert.deepEqual(physical(fs.fstatSync(fd, { bigint: true })), physical(before));
      for (;;) {
        assert(Date.now() + 20000 < finalizeDeadline, "archive byte-read reserve exhausted");
        const count = fs.readSync(fd, buffer, 0, buffer.length, null);
        if (count === 0) break;
        digest.update(buffer.subarray(0, count));
      }
      assert.deepEqual(physical(fs.fstatSync(fd, { bigint: true })), physical(before));
    } finally {
      fs.closeSync(fd);
    }
    assert.deepEqual(physical(fs.lstatSync(file, { bigint: true })), physical(before));
    if (name.endsWith(".argv0")) {
      const group = file.slice(0, -"argv0".length) + "group.json",
        exit = file.slice(0, -"argv0".length) + "exit.json";
      assert(fs.existsSync(exit), `unknown command completion ${relative}`);
      if (asRecord(readJson(exit)).state === "not-started")
        assert.equal(
          fs.readFileSync(file.slice(0, -"argv0".length) + "status", "utf8"),
          "NOT_STARTED\n",
        );
      else {
        assert(fs.existsSync(group), `missing group completion ${relative}`);
        assert.equal(asRecord(readJson(group)).drained, true);
      }
    }
    report.files.push({
      path: relative,
      bytes: String(before.size),
      sha256: digest.digest("hex"),
      mode: String(before.mode),
      dev: String(before.dev),
      ino: String(before.ino),
      mtimeNs: String(before.mtimeNs),
      ctimeNs: String(before.ctimeNs),
    });
  }
}
try {
  inventory(root);
} catch (error) {
  report.errors.push(explain(error));
}
if (report.errors.length === 0)
  report.state = "ARCHIVE_READABLE_CUSTODY_COMPLETE_ROOT_REVIEW_REQUIRED";
save(path.join(root, "archive-inventory.json"), report);
if (Date.now() + 20000 < finalizeDeadline) {
  const destination = path.join(path.dirname(root), "linked-editing-method-v4.tgz");
  const result = await capture({
    evidence: path.join(path.dirname(root), "linked-editing-archive-command"),
    label: "archive",
    argv: ["tar", "-czf", destination, "-C", path.dirname(root), path.basename(root)],
    cwd: process.cwd(),
    env: process.env,
    deadline: finalizeDeadline - 15000,
  });
  save(path.join(root, "archive-result.json"), {
    ...result,
    destination,
    completeInventory: report.errors.length === 0,
    performanceQualified: false,
    rootReviewRequired: true,
  });
  assert(
    result.passed && report.errors.length === 0,
    "archive/work incompleteness remains explicit HOLD; originals are fallback upload",
  );
} else
  throw new Error(
    "validated archive budget unavailable; no late traversal or completeness claim; original root is fallback upload",
  );
