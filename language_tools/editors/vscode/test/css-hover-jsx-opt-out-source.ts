import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { SourceTreeEntry } from "./css-hover-foreground-source.ts";
import {
  warmHoverTypedEntry,
  warmHoverTypedSourceSha256,
} from "./css-hover-initial-project-source.ts";

export const jsxOptOutTypedSourceSha256 =
  "f341f7d928bb667927457fda2d1a53fd2013464dcf73a0a29766dbe2ad493a50";
export const jsxOptOutTypedEntry: SourceTreeEntry = Object.freeze({
  ...warmHoverTypedEntry,
  oid: "a04021fe464281c7b6b7691077e30642707a8b8c",
});
const transitionSha256 = "ea868bf45943700c19b9fab8577f5e878d69c7a10926a8e60c20be63cedf8364";
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const blob = (bytes: Uint8Array): string =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

// Only this complete reviewed source can restore the preceding warm-hover
// source. The five exact edits move the two existing JSX gates; every other
// byte and every preceding CSS source layer remains authenticated.
export function invertJsxOptOutSource(bytes: unknown): Buffer {
  assert(Buffer.isBuffer(bytes), "complete JSX opt-out source bytes required");
  assert.equal(hash(bytes), jsxOptOutTypedSourceSha256, "unreviewed JSX opt-out source");
  assert.equal(blob(bytes), jsxOptOutTypedEntry.oid, "unreviewed JSX opt-out blob");
  const raw = fs.readFileSync(
    new URL(
      "../../../../tests/_fixtures/tooling/jsx-opt-out-context-14488/transition.json",
      import.meta.url,
    ),
  );
  assert.equal(hash(raw), transitionSha256, "unreviewed JSX opt-out transition");
  const transition = JSON.parse(raw.toString("utf8")) as {
    schema: string;
    version: number;
    source: string;
    reviewedRevision: string;
    before: { sha256: string; blob: string };
    after: { sha256: string; blob: string };
    edits: { offset: number; before: string; after: string }[];
  };
  assert.equal(transition.schema, "vize.jsx-opt-out-source-transition");
  assert.equal(transition.version, 1);
  assert.equal(transition.source, jsxOptOutTypedEntry.path);
  assert.equal(transition.reviewedRevision, "0d9600ef78741a9fead8fd0f2ea60844fef653f7");
  assert.deepEqual(transition.before, {
    sha256: warmHoverTypedSourceSha256,
    blob: warmHoverTypedEntry.oid,
  });
  assert.deepEqual(transition.after, {
    sha256: jsxOptOutTypedSourceSha256,
    blob: jsxOptOutTypedEntry.oid,
  });
  assert.equal(transition.edits.length, 5);
  let end = 0;
  for (const edit of transition.edits) {
    assert(Number.isSafeInteger(edit.offset) && edit.offset >= end);
    end = edit.offset + Buffer.byteLength(edit.after);
    assert(end <= bytes.length);
  }
  let restored = Buffer.from(bytes);
  for (const edit of transition.edits.toReversed()) {
    const selected = Buffer.from(edit.after);
    assert.deepEqual(restored.subarray(edit.offset, edit.offset + selected.length), selected);
    restored = Buffer.concat([
      restored.subarray(0, edit.offset),
      Buffer.from(edit.before),
      restored.subarray(edit.offset + selected.length),
    ]);
  }
  assert.equal(hash(restored), warmHoverTypedSourceSha256, "whole JSX opt-out inverse differs");
  assert.equal(blob(restored), warmHoverTypedEntry.oid, "whole preceding typed blob differs");
  return restored;
}
