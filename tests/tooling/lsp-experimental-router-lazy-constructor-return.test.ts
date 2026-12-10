/** Authenticate the lazy return successor and retain all protocol packets. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { custody, generatedGolden } from "./support/lsp/experimental-router-goldens.ts";
import { beforeLazyConstructorReturn } from "../_helpers/lazy-constructor-return-output-transition.ts";
import { lazyConstructorReturnPredecessor } from "./support/lsp/experimental-router-lazy-constructor-return.ts";
import {
  tsxPropValuesExpectedPredecessor,
  tsxPropValuesPredecessor,
} from "./support/lsp/experimental-router-tsx-prop-values-14166.ts";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const raw = fs.readFileSync(path.join(custody, "lazy-constructor-return.json"));
assert.equal(sha(raw), "f3a73d52597c778b4d0b5106e22e112329e7fcbb461d374a44016fd8ceb3fa8c");
const receipt = JSON.parse(raw.toString());

test("all six complete router outputs retain their authenticated historical ancestry", () => {
  assert.equal(receipt.entries.length, 6);
  for (const variant of ["lf", "crlf", "explicit"]) {
    const expected = JSON.parse(
      fs.readFileSync(path.join(custody, `${variant}.expected.json`), "utf8"),
    );
    for (const kind of ["valid", "invalid"] as const) {
      const entry = expected.generated[kind];
      const bytes = fs.readFileSync(path.join(custody, entry.file));
      const tsx = tsxPropValuesPredecessor(custody, entry, bytes);
      const previous = lazyConstructorReturnPredecessor(custody, tsx.entry, tsx.bytes);
      assert.equal(beforeLazyConstructorReturn(tsx.bytes.toString()), previous.bytes.toString());
      assert.equal(generatedGolden(expected, kind), bytes.toString());
      assert.throws(() =>
        lazyConstructorReturnPredecessor(
          custody,
          tsx.entry,
          Buffer.concat([tsx.bytes, Buffer.from("\n")]),
        ),
      );
    }
  }
});

test("every complete router request, response and diagnostic packet remains unchanged", () => {
  assert.equal(receipt.expectedPackets.length, 3);
  for (const packet of receipt.expectedPackets) {
    const read = (entry: { file: string; bytes: number; sha256: string }) => {
      const bytes =
        entry === packet.current
          ? tsxPropValuesExpectedPredecessor(custody, entry.file.split(".")[0]!)
          : fs.readFileSync(path.join(custody, entry.file));
      assert.equal(bytes.length, entry.bytes);
      assert.equal(sha(bytes), entry.sha256);
      return JSON.parse(bytes.toString());
    };
    const { generated: previousGenerated, ...previous } = read(packet.previous);
    const { generated: currentGenerated, ...current } = read(packet.current);
    assert.deepEqual(current, previous);
    for (const kind of ["valid", "invalid"]) {
      const entry = receipt.entries.find(
        (entry: any) => entry.current.file === currentGenerated[kind].file,
      );
      assert.ok(entry);
      assert.equal(entry.historicalPrevious.file, previousGenerated[kind].file);
      assert.equal(entry.historicalPrevious.sha256, previousGenerated[kind].sha256);
    }
  }
});
