import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { refreshAll } from "../../tools/commands/fixtures/canon-goldens.ts";
import { embeddedHunk, lineHunks, replayHunks } from "../../tools/support/fixtures/hunks.ts";

const root = path.resolve(import.meta.dirname, "../..");

test("every committed golden, receipt and digest is what the generator derives", async () => {
  assert.deepEqual([...(await refreshAll(root)).changed.keys()], []);
});

test("a moved projection record moves its receipt and the receipt's digest constant", async (t) => {
  const capture = fs.mkdtempSync(path.join(os.tmpdir(), "canon-goldens-"));
  t.after(() => fs.rmSync(capture, { recursive: true, force: true }));
  const evidence = "crates/vize_maestro/tests/davinci_ts40_projection_support/evidence";
  const owner = fs.readFileSync(path.join(root, `${evidence}.rs`), "utf8");
  const layer = /record\.as_str\(\),\s*(\w+)::slots\(/u.exec(owner)![1]!;
  const module = fs.readFileSync(path.join(root, evidence, `${layer}.rs`), "utf8");
  const record = /"([^"]*options-api-slots[^"]*\/projection-record\.txt)"/u.exec(module)![1]!;
  const text = fs.readFileSync(path.join(root, evidence, record), "utf8");
  const moved = text.replace(/^text=(\d+):/mu, (_, bytes: string) => `text=${Number(bytes) + 5}:`);
  fs.writeFileSync(path.join(capture, "options-api-slots.record"), moved);

  const { changed } = await refreshAll(root, { capture });
  const golden = path.normalize(path.join(evidence, record));
  const receipt = path.join(path.dirname(golden), "receipt.json");
  assert.deepEqual([...changed.keys()].sort(), [golden, receipt, `${evidence}/${layer}.rs`].sort());
  const before = JSON.parse(fs.readFileSync(path.join(root, receipt), "utf8"));
  const after = JSON.parse(changed.get(receipt)!);
  assert.equal(after.delta.canonGeneratedTextBytes, before.delta.canonGeneratedTextBytes + 5);
  assert.deepEqual(after.predecessor, before.predecessor);
  assert.equal(after.scope, before.scope);
});

test("line hunks are unique on both sides and replay exactly", () => {
  const before = "a\nb\nc\nb\nd\n";
  const after = "a\nx\nc\nb\nb\nd\n";
  const hunks = lineHunks(before, after);
  assert.equal(replayHunks(before, hunks, "before"), after);
  assert.equal(replayHunks("a\na\n", [{ before: "a\n", after: "b\n" }], "before"), undefined);
  assert.deepEqual(embeddedHunk("a\nb\nc\nd\n", "a\nx\nc\ny\nd\n"), {
    before: "b\nc\n",
    after: "x\nc\ny\n",
  });
});
