// Retain the original fix-history packets while admitting only the checked
// props display: a component's whole-props check prints the child's props and
// Vue's public attrs instead of generated aliases. Only message text changes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./sha256.ts";

type Change = { at: Array<string | number>; before: string; after: string };
type Entry = { id: string; changes: Change[] };
const receiptPath = "tests/_fixtures/differential/lsp-history/authored-prop-types-successor.json";
const receiptSha256 = "1817eb13ebb9a30b97944efb1d62448fb50776982c5e3b26dad52add999f0390";

export function withAuthoredPropTypesSuccessor(
  root: string,
  id: string,
  previous: unknown,
): unknown {
  const raw = fs.readFileSync(path.join(root, receiptPath));
  assert.equal(sha256(raw), receiptSha256);
  const record = JSON.parse(raw.toString("utf8"));
  assert.equal(record.schema, "vize.lsp.authored-prop-types-successor.v1");
  assert.deepEqual(record.credit, { wholeProductNative: false, parity: false });
  const entry = (record.cases as Entry[]).find((row) => row.id === id);
  if (entry === undefined) return previous;
  assert(entry.changes.length > 0);
  const current = structuredClone(previous);
  for (const change of entry.changes) {
    const key = change.at.at(-1);
    assert.equal(key, "message", "only diagnostic message text may change");
    let parent: unknown = current;
    for (const step of change.at.slice(0, -1)) {
      assert(parent !== null && typeof parent === "object" && Object.hasOwn(parent, step));
      parent = (parent as Record<string | number, unknown>)[step];
    }
    assert(parent !== null && typeof parent === "object");
    const target = parent as Record<string, unknown>;
    assert.equal(target.message, change.before, `${id}: recorded message`);
    target.message = change.after;
  }
  return current;
}
