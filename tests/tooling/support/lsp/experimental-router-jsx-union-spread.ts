import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  jsxUnionSpreadGeneratedEdits,
  jsxUnionSpreadHelperEdit,
} from "../../../../tools/support/compat/content-mapper/jsx-union-spread-transition.ts";

type GoldenEntry = { file: string; sha256: string };
type Identity = { file: string; sha256: string; bytes: number };
type Edit = { before: string; after: string };

const receiptSha256 = "4c39673dc7bacbf0290bd7d2dc492063147aae49f2c16356c4389a708efc6667";
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

/** Every byte offset at which an edit starts, with the bytes it adds. */
function editSites(text: string, helper: Edit, generated: Edit[]) {
  assert.equal(text.split(helper.before).length, 2, "one JSX union spread helper predecessor");
  assert.equal(text.includes(helper.after), false);
  const sites: Array<{ at: number; edit: Edit }> = [
    { at: text.indexOf(helper.before), edit: helper },
  ];
  for (const edit of generated) {
    assert.equal(text.includes(edit.after), false);
    for (let at = text.indexOf(edit.before); at >= 0; at = text.indexOf(edit.before, at + 1))
      sites.push({ at, edit });
  }
  return sites.sort((left, right) => left.at - right.at);
}

/**
 * The successor of a generated golden whose component constructor gains the
 * `$JsxSource` parameter and whose `$ComponentInstanceFor` routes TSX union
 * spreads: every generated map coordinate after an edit moves by the bytes the
 * edits before it add. Nothing else may differ.
 */
export function applyJsxUnionSpread(previous: Buffer): Buffer {
  const text = previous.toString("utf8");
  const sites = editSites(text, jsxUnionSpreadHelperEdit(), jsxUnionSpreadGeneratedEdits());
  assert.ok(sites.length > 1, "a generated golden carries a component constructor");
  const starts = sites.map(({ at }) => Buffer.byteLength(text.slice(0, at)));
  const growth = sites.map(
    ({ edit }) => Buffer.byteLength(edit.after) - Buffer.byteLength(edit.before),
  );
  const shift = (offset: string) => {
    let moved = Number(offset);
    for (const [index, start] of starts.entries())
      if (Number(offset) >= start) moved += growth[index]!;
    return String(moved);
  };
  let current = "";
  let cursor = 0;
  for (const { at, edit } of sites) {
    current += text.slice(cursor, at) + edit.after;
    cursor = at + edit.before.length;
  }
  current += text.slice(cursor);
  return Buffer.from(
    current.replace(
      /@vize-map: (\d+):(\d+) -> /gu,
      (_, start: string, end: string) => `@vize-map: ${shift(start)}:${shift(end)} -> `,
    ),
  );
}

/**
 * Authenticate a JSX union spread golden as its `withDefaults` predecessor plus
 * the certified edits, and return that predecessor.
 */
export function jsxUnionSpreadPredecessor(
  custody: string,
  entry: GoldenEntry,
  bytes: Buffer,
): { entry: GoldenEntry; bytes: Buffer } {
  if (!entry.file.includes(".jsx-union-spread")) return { entry, bytes };
  const receiptBytes = fs.readFileSync(path.join(custody, "jsx-union-spread.json"));
  assert.equal(sha256(receiptBytes), receiptSha256);
  const receipt = JSON.parse(receiptBytes.toString("utf8"));
  assert.equal(receipt.schema, "vize.experimental-router-jsx-union-spread-transition.v1");
  assert.equal(receipt.qualificationCredit, false);
  const transition = receipt.entries.find(
    (row: { current: Identity }) => row.current.file === entry.file,
  );
  assert.ok(transition);
  assert.equal(transition.current.sha256, entry.sha256);
  assert.deepEqual(
    { sha256: sha256(bytes), bytes: bytes.length },
    { sha256: transition.current.sha256, bytes: transition.current.bytes },
  );
  const previous = fs.readFileSync(path.join(custody, transition.previous.file));
  assert.deepEqual(
    { sha256: sha256(previous), bytes: previous.length },
    { sha256: transition.previous.sha256, bytes: transition.previous.bytes },
  );
  assert.deepEqual(applyJsxUnionSpread(previous), bytes);
  // Completion data positions sit after every edit and move by their growth.
  const text = previous.toString("utf8");
  const sites = editSites(text, jsxUnionSpreadHelperEdit(), jsxUnionSpreadGeneratedEdits());
  for (const moved of Object.values(receipt.completionDataPositions) as Array<{
    before: number;
    after: number;
  }>) {
    const growth = sites
      .filter(({ at }) => Buffer.byteLength(text.slice(0, at)) <= moved.before)
      .reduce(
        (sum, { edit }) => sum + Buffer.byteLength(edit.after) - Buffer.byteLength(edit.before),
        0,
      );
    assert.equal(moved.after - moved.before, growth);
  }
  return {
    entry: { file: transition.previous.file, sha256: transition.previous.sha256 },
    bytes: previous,
  };
}
