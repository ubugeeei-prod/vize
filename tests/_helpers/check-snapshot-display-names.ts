/**
 * The display-name successor of the closed check snapshot book.
 *
 * Diagnostics name a component's instance, component, slots and Options API
 * receiver after what the user wrote, and checked props print in authored
 * terms. Each row pins the whole new snapshot and proves it is exactly the
 * book's current snapshot after those edits: undoing the generated display
 * names in every `virtualTs`, the recorded remaining hunks and the recorded
 * message changes restores the previous packet byte for byte.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { readSnapshotSuccessor } from "./check-snapshot-successors.ts";
import { beforeComponentDisplayNames } from "./component-display-names-transition.ts";

export const DISPLAY_NAME_BOOK =
  "tests/_fixtures/check-snapshot-successors-display-names/manifest.json";
export const DISPLAY_NAME_BOOK_SHA256 =
  "38ed46ba33b46dff7a9f3fa83a108b35f5010de62e8c797021fc7ff6ce72097f";
const sha = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");

type Edit = { before: string; after: string };
type Row = {
  id: string;
  previous: { snapshotName: string; sha256: string };
  current: { snapshotName: string; sha256: string };
  /** Hunks a `virtualTs` keeps after its display names are undone. */
  edits: Array<Edit & { file: string }>;
  /** Diagnostic messages that changed, by file and position. */
  messages: Array<Edit & { file: string; index: number }>;
};
type Book = { schema: string; version: number; qualificationCredit: boolean; rows: Row[] };
type Report = {
  files: Array<{ file: string; virtualTs?: string; diagnostics: string[] }>;
  [key: string]: unknown;
};

const snapshotPath = (repoRoot: string, name: string) =>
  path.join(repoRoot, "tests/snapshots/check/__snapshots__", `${name}.snap`);

/** The previous packet a display-name successor restores to, or a failed assertion. */
export function restoreDisplayNameSnapshot(current: Report, row: Row): Report {
  const restored = structuredClone(current);
  for (const file of restored.files) {
    if (file.virtualTs !== undefined) {
      let text = beforeComponentDisplayNames(file.virtualTs);
      for (const edit of row.edits.filter((edit) => edit.file === file.file)) {
        assert.equal(text.split(edit.after).length, 2, `${file.file}: one owner per hunk`);
        text = text.replace(edit.after, () => edit.before);
      }
      file.virtualTs = text;
    }
    for (const message of row.messages.filter((message) => message.file === file.file)) {
      assert.equal(file.diagnostics[message.index], message.after, `${file.file}: message`);
      file.diagnostics[message.index] = message.before;
    }
  }
  return restored;
}

export function readDisplayNameBook(repoRoot: string): Book {
  const bytes = fs.readFileSync(path.join(repoRoot, DISPLAY_NAME_BOOK));
  assert.equal(sha(bytes), DISPLAY_NAME_BOOK_SHA256, "closed display-name book changed");
  const book = JSON.parse(bytes.toString()) as Book;
  assert.equal(book.schema, "vize.check-display-name-snapshot-successors");
  assert.equal(book.version, 1);
  assert.equal(book.qualificationCredit, false);
  return book;
}

/**
 * The display-name successor of `id`'s book snapshot. The previous snapshot
 * and receipt come from the closed book; the new snapshot is accepted only as
 * their exact display-name successor.
 */
export function readDisplayNameSnapshotSuccessor<T extends Record<string, unknown> | null>(
  repoRoot: string,
  id: string,
  previousReceipt: T,
): { snapshotName: string; receipt: T } {
  const previous = readSnapshotSuccessor(repoRoot, id, previousReceipt);
  const row = readDisplayNameBook(repoRoot).rows.find((row) => row.id === id);
  assert.ok(row, `no display-name successor for ${id}`);
  assert.equal(row.previous.snapshotName, previous.snapshotName);
  const before = fs.readFileSync(snapshotPath(repoRoot, row.previous.snapshotName));
  const after = fs.readFileSync(snapshotPath(repoRoot, row.current.snapshotName));
  assert.equal(sha(before), row.previous.sha256, row.previous.snapshotName);
  assert.equal(sha(after), row.current.sha256, row.current.snapshotName);
  assert.deepEqual(
    restoreDisplayNameSnapshot(JSON.parse(after.toString()) as Report, row),
    JSON.parse(before.toString()),
    `${id}: only display names changed`,
  );
  if (previous.receipt === null)
    return { snapshotName: row.current.snapshotName, receipt: previous.receipt };
  const receipt: Record<string, unknown> = {
    ...previous.receipt,
    snapshotSha256: row.current.sha256,
  };
  assert.equal(previous.receipt.snapshotSha256, row.previous.sha256);
  if ("diagnosticSha256" in receipt) {
    const report = JSON.parse(after.toString()) as Report;
    receipt.diagnosticSha256 = sha(
      JSON.stringify(report.files.map(({ file, diagnostics }) => ({ file, diagnostics }))),
    );
  }
  return { snapshotName: row.current.snapshotName, receipt: receipt as T };
}
