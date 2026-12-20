// The public slot return type now satisfies Vue. The emit constraint and
// invalid slot argument still fail. Share the CLI's reviewed changes (#14922).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { HistoryRecord } from "./lsp-history.ts";
import { sha256 } from "./sha256.ts";

const prefix = "lsp/fix-history/tc-public-instance-contract-alignment-6027-";
const names = new Map([
  [
    "public-instance-exact-emit-and-constraint-controls",
    "public-instance-exact-emit-and-constraint-controls",
  ],
  [
    "public-instance-satisfies-component-public-instanc",
    "public-instance-satisfies-component-public-instance",
  ],
]);

type Diagnostic = { code: number; message: string; severity: number; line: number; column: number };
type Change = { index: number; before: Diagnostic; after: Diagnostic };

// These two chains consist of a single child at each depth.
function chain(message: string) {
  return message
    .split("\n")
    .map((line, depth) => "  ".repeat(depth) + line)
    .join("\n");
}

export function withPublicSlotInstanceSuccessor(
  root: string,
  id: string,
  previous: HistoryRecord[],
) {
  const name = id.startsWith(prefix) && names.get(id.slice(prefix.length));
  if (!name) return previous;
  const raw = readFileSync(
    path.join(root, "tests/_fixtures/tooling/public-slot-instance-6027-diagnostics.json"),
  );
  assert.equal(sha256(raw), "dfb8df77fe2d5a16294a378eefcb1240610ee7d7c12ca12845ad3caf911ecec9");
  const record = JSON.parse(raw.toString("utf8"));
  assert.equal(record.qualificationCredit, false);
  const current = structuredClone(previous);
  const packet = current[0];
  assert(packet && "diagnostics" in packet);
  for (const { index, before, after } of record.cases[name] as Change[]) {
    const diagnostic = packet.diagnostics[index] as {
      code: number;
      message: string;
      severity: number;
      range: { start: { line: number; character: number } };
    };
    assert.equal(diagnostic.code, before.code);
    assert.equal(diagnostic.message, chain(before.message));
    assert.equal(diagnostic.severity, before.severity);
    assert.deepEqual(diagnostic.range.start, {
      line: before.line - 1,
      character: before.column - 1,
    });
    assert.deepEqual(
      [after.line, after.column, after.severity],
      [before.line, before.column, before.severity],
    );
    diagnostic.code = after.code;
    diagnostic.message = chain(after.message);
  }
  return current;
}
