import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { receipt } from "./files.mjs";
export function guardJournal(evidence, expectedCommands) {
  const raw = readFileSync(path.join(evidence, "commands.jsonl"), "utf8");
  assert(raw.endsWith("\n"));
  const rows = raw.trimEnd().split("\n").map(JSON.parse);
  assert.equal(rows.length, expectedCommands * 2);
  const labels = new Set();
  for (let index = 0; index < rows.length; index += 2) {
    const start = rows[index],
      end = rows[index + 1];
    assert.equal(start.phase, "start");
    assert.equal(end.phase, "end");
    assert(!labels.has(start.label));
    labels.add(start.label);
    for (const key of ["label", "executable", "args", "cwd", "stdout", "stderr", "started_at"])
      assert.deepEqual(end[key], start[key]);
    assert(end.ended_at);
    if (end.status === 0 || end.status === 2)
      assert(Number.isSafeInteger(end.child_pid) && end.child_pid > 0);
    for (const stream of ["stdout", "stderr"]) {
      assert(end[stream].startsWith(evidence + path.sep));
      const current = receipt(end[stream]);
      assert.equal(current.bytes, end[stream + "_bytes"]);
      assert.equal(current.sha256, end[stream + "_sha256"]);
    }
  }
  return {
    commands: expectedCommands,
    complete_pairs: labels.size,
    raw_streams: expectedCommands * 2,
  };
}
