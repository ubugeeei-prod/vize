/** Whole-byte ancestry for the file-named component types in router output. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { custody, generatedGolden } from "./support/lsp/experimental-router-goldens.ts";
import {
  applyComponentDisplayNames,
  componentDisplayNamesExpectedPredecessor,
  componentDisplayNamesPredecessor,
} from "./support/lsp/experimental-router-component-display-names.ts";

test("all six display-name successors retain their complete older router output", () => {
  for (const variant of ["lf", "crlf", "explicit"]) {
    const expected = JSON.parse(
      fs.readFileSync(path.join(custody, `${variant}.expected.json`), "utf8"),
    );
    for (const kind of ["valid", "invalid"] as const) {
      const entry = expected.generated[kind];
      const bytes = fs.readFileSync(path.join(custody, entry.file));
      const previous = componentDisplayNamesPredecessor(custody, entry, bytes);
      assert.ok(previous.entry.file.includes(".tsx-prop-values-14166."));
      assert.deepEqual(applyComponentDisplayNames(previous.bytes), bytes);
      assert.equal(generatedGolden(expected, kind), bytes.toString());
      assert.throws(() =>
        componentDisplayNamesPredecessor(custody, entry, Buffer.concat([bytes, Buffer.from("\n")])),
      );
    }
    const previousPacket = JSON.parse(
      componentDisplayNamesExpectedPredecessor(custody, variant).toString(),
    );
    assert.ok(previousPacket.generated.valid.file.includes(".tsx-prop-values-14166."));
  }
  assert.throws(() => applyComponentDisplayNames(Buffer.from("type $ComponentInstance = {};\n")));
});
