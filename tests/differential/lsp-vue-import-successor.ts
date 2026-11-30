// Retain the original fix-history packets while admitting only the #14176
// Vue API import edits captured from the source-built LSP in Actions.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./sha256.ts";

type Addition = { at: Array<string | number>; value: unknown };
type Entry = {
  id: string;
  before: { path: string; sha256: string };
  after: { path: string; sha256: string };
  additions: Addition[];
};
const ids = [
  "lsp/fix-history/member-completion-without-vue-extras-3936",
  "lsp/fix-history/panic-free-completion-inlay-selection",
];
const receiptPath = "tests/_fixtures/differential/lsp-history/vue-import-successor-14176.json";
const receiptSha256 = "a5187bd94b7ee50f14fe4dae8c64ec7b0a3c683978dc5aa51d0269480eeed6cb";

function itemAt(value: unknown, location: Addition["at"]): Record<string, unknown> {
  for (const key of location) {
    assert(value !== null && typeof value === "object");
    assert(Object.hasOwn(value, key));
    value = (value as Record<string | number, unknown>)[key];
  }
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Every old field, response, candidate, ordering and count must survive. */
export function verifyVueCompletionImportSuccessor(
  before: unknown,
  after: unknown,
  additions: Addition[],
): void {
  assert(additions.length > 0);
  const restored = structuredClone(after);
  const visited = new Set<string>();
  for (const addition of additions) {
    const key = JSON.stringify(addition.at);
    assert(!visited.has(key), "one import edit per completion");
    visited.add(key);
    const previous = itemAt(before, addition.at);
    const current = itemAt(restored, addition.at);
    assert.equal(typeof previous.label, "string");
    assert.match(previous.label as string, /^[A-Za-z_$][\w$]*$/u);
    assert(!Object.hasOwn(previous, "additionalTextEdits"));
    assert.deepEqual(current.additionalTextEdits, addition.value);
    assert.deepEqual(addition.value, [
      {
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } },
        newText: `import { ${previous.label} } from 'vue';\n`,
      },
    ]);
    delete current.additionalTextEdits;
  }
  assert.deepEqual(restored, before, "only the recorded Vue API import edits may differ");
}

export function withVueCompletionImportSuccessor(
  root: string,
  id: string,
  originalBytes: Buffer,
): unknown {
  const before = JSON.parse(originalBytes.toString("utf8")) as unknown;
  if (!ids.includes(id)) return before;
  const raw = fs.readFileSync(path.join(root, receiptPath));
  assert.equal(sha256(raw), receiptSha256);
  const record = JSON.parse(raw.toString("utf8"));
  assert.equal(record.schema, "vize.lsp.vue-completion-import-successor.v1");
  assert.equal(record.issue, 14176);
  assert.deepEqual(record.credit, { wholeProductNative: false, parity: false });
  assert.deepEqual(
    record.cases.map((entry: Entry) => entry.id),
    ids,
  );
  assert.deepEqual(
    record.cases.map((entry: Entry) => entry.additions.length),
    [1, 20],
  );
  const buildRaw = fs.readFileSync(path.join(root, record.source.buildReceipt.path));
  assert.equal(sha256(buildRaw), record.source.buildReceipt.sha256);
  const build = JSON.parse(buildRaw.toString("utf8"));
  assert.equal(build.schema, "vize.differential.build");
  assert.equal(build.sourceRevision, record.source.revision);
  assert.equal(record.source.run, 46487611777);
  const entry = (record.cases as Entry[]).find((entry) => entry.id === id)!;
  assert.equal(sha256(originalBytes), entry.before.sha256);
  const afterRaw = fs.readFileSync(path.join(root, entry.after.path));
  assert.equal(sha256(afterRaw), entry.after.sha256);
  const after = JSON.parse(afterRaw.toString("utf8")) as unknown;
  verifyVueCompletionImportSuccessor(before, after, entry.additions);
  return after;
}
