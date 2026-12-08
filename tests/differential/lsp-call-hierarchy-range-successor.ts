// Preserve the original #6272 packet while admitting only two source-proven
// caller ranges captured from the source-built LSP for #14469.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./sha256.ts";

export const CALL_HIERARCHY_RANGE_ID = "lsp/fix-history/project-call-hierarchy-6272";
const receiptPath =
  "tests/_fixtures/differential/lsp-history/call-hierarchy-range-successor-14469.json";
const receiptSha256 = "3a0320088d3468e77b7e18271f9f304877995e9a1faa41a2aaf2be26c626b3f4";
const locations = [
  [0, "result", 0],
  [3, "result", 0, "from"],
  [3, "result", 1, "from"],
];
const callers = [
  {
    file: "App.vue",
    name: "caller",
    end: 38,
    sourceSha256: "e4b6cbe05ce552ae3b6d150047bd263d9f7735ea0fa7daa5e22a50b30b1dc1cb",
  },
  {
    file: "Closed.vue",
    name: "closedCaller",
    end: 44,
    sourceSha256: "cb3e89cc469e91db17f4982548775260b088d41a2d7e8436c27925a7c75755b0",
  },
];

function itemAt(value: unknown, location: (string | number)[]): Record<string, unknown> {
  for (const key of location) {
    assert(value !== null && typeof value === "object" && Object.hasOwn(value, key));
    value = (value as Record<string | number, unknown>)[key];
  }
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** No field other than these three ranges, naming two authored functions, may change. */
export function verifyCallHierarchyRangeSuccessor(
  before: unknown,
  after: unknown,
  files: Record<string, string>,
): void {
  for (const caller of callers) {
    const source = files[caller.file];
    assert.equal(typeof source, "string");
    assert.equal(sha256(Buffer.from(source)), caller.sourceSha256, "exact authored source");
    const line = source.split("\n")[2];
    assert.equal(line, `function ${caller.name}() { return library() }`);
    assert.equal(line?.length, caller.end, "full authored UTF-16 range");
  }
  const restored = structuredClone(after);
  for (const [index, location] of locations.entries()) {
    const caller = callers[index === 2 ? 1 : 0];
    assert(caller);
    const previous = itemAt(before, location);
    const current = itemAt(restored, location);
    const selection = {
      start: { line: 2, character: 9 },
      end: { line: 2, character: 9 + caller.name.length },
    };
    assert.equal(previous.name, caller.name);
    assert.equal(previous.uri, `\${workspace}/${caller.file}`);
    assert.deepEqual(previous.selectionRange, selection);
    assert.deepEqual(previous.range, selection, "the historical range collapsed to selection");
    assert.deepEqual(current.range, {
      start: { line: 2, character: 0 },
      end: { line: 2, character: caller.end },
    });
    current.range = previous.range;
  }
  assert.deepEqual(
    restored,
    before,
    "selection, call sites, other items and every step must survive",
  );
}

export function withCallHierarchyRangeSuccessor(
  root: string,
  id: string,
  originalBytes: Buffer,
  previous: unknown,
): unknown {
  if (id !== CALL_HIERARCHY_RANGE_ID) return previous;
  const raw = fs.readFileSync(path.join(root, receiptPath));
  assert.equal(sha256(raw), receiptSha256);
  const record = JSON.parse(raw.toString("utf8"));
  assert.equal(record.schema, "vize.lsp.call-hierarchy-range-successor.v1");
  assert.equal(record.pr, 14469);
  assert.equal(record.id, id);
  assert.deepEqual(record.credit, { wholeProductNative: false, parity: false });
  assert.deepEqual(record.locations, locations);
  const read = (reference: { path: string; sha256: string }) => {
    const bytes = fs.readFileSync(path.join(root, reference.path));
    assert.equal(sha256(bytes), reference.sha256, reference.path);
    return bytes;
  };
  assert.equal(
    record.before.expected.path,
    "tests/_fixtures/differential/lsp-history/project-call-hierarchy-6272/expected.json",
  );
  assert.equal(sha256(originalBytes), record.before.expected.sha256);
  assert.deepEqual(previous, JSON.parse(originalBytes.toString("utf8")));
  const originalCase = JSON.parse(read(record.before.case).toString("utf8"));
  assert.equal(originalCase.id, id);
  const buildRaw = read(record.source.build);
  const build = JSON.parse(buildRaw.toString("utf8"));
  assert.equal(build.schema, "vize.differential.build");
  assert.equal(build.sourceRevision, "791a98e29cf05303a546a393150ec5ef2460c62c");
  assert.equal(record.source.testedMerge, build.sourceRevision);
  assert.equal(record.source.prHead, "ef9c6ff89897adc80cda3c79a5fdbdcb5c7eb162");
  assert.equal(record.source.run, 47491028326);
  assert.equal(record.source.job, 145584013279);
  assert.equal(record.source.artifact, 15920063952);
  const sourceBuildRaw = read(record.source.sourceBuild);
  const sourceBuild = JSON.parse(sourceBuildRaw.toString("utf8"));
  const use = JSON.parse(read(record.source.sourceUse).toString("utf8"));
  assert.equal(use.schema, "vize.source-cli.consumer-use");
  assert.deepEqual(use.producerIdentity, sourceBuild.identity);
  assert.deepEqual(use.consumerIdentity, sourceBuild.identity);
  assert.equal(use.producerReceiptSha256, sha256(sourceBuildRaw));
  assert.equal(sourceBuild.identity.sourceRevision, build.sourceRevision);
  assert.equal(sourceBuild.identity.sourceTree, record.source.tree);
  assert.equal(sourceBuild.identity.runId, String(record.source.run));
  assert.deepEqual(use.members, sourceBuild.members);
  assert.equal(
    sourceBuild.members.find((member: { path: string }) => member.path === build.binaryPath).sha256,
    build.binarySha256,
  );
  assert.equal(
    sourceBuild.members.find(
      (member: { path: string }) => member.path === "target/ci/vize.differential-build.json",
    ).sha256,
    sha256(buildRaw),
  );
  const captured = JSON.parse(read(record.source.rawCapture).toString("utf8"));
  assert.equal(captured.length, 1);
  assert.equal(captured[0].id, id);
  assert.equal(captured[0].equal, false);
  const after = JSON.parse(read(record.after).toString("utf8"));
  assert.deepEqual(after, captured[0].actual, "whole actual captured response");
  verifyCallHierarchyRangeSuccessor(previous, after, originalCase.files);
  return after;
}
