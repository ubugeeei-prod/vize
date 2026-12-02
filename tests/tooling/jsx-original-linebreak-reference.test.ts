import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import {
  captureOriginalLinebreakReference,
  originalLinebreakInputs,
} from "./support/jsx-original-linebreak-reference.ts";

test("original CR, CRLF and Unicode JSX text bytes pin independent Babel runtime and source positions", async () => {
  const bytes = fs.readFileSync(
    new URL(
      "../_fixtures/differential/jsx/original-linebreak-reference-20261203.json",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "7de1196393a2b471d44a7b9b1e3f5fd83d72ed295071234c96a42401e238d244",
  );
  assert.equal(originalLinebreakInputs.length, 20);
  const observed = await captureOriginalLinebreakReference();
  assert.equal(observed.cases.length, 20);
  for (const row of observed.cases) {
    assert.equal(Buffer.from(row.originalBase64, "base64").toString(), row.source);
    assert.equal(row.originalSha256, createHash("sha256").update(row.source).digest("hex"));
    assert.deepEqual(row.map.sourcesContent, [row.source]);
    assert.equal(row.expected.production.length, 4);
    assert.equal(row.expected.development.length, 4);
    assert.ok(row.positions.length > 0);
    for (const position of row.positions)
      assert.equal(
        Buffer.from(position.originalBase64, "base64").toString(),
        row.source.slice(position.start, position.end),
      );
  }
  const byId = (id: string) => {
    const row = observed.cases.find((row) => row.id === id);
    assert.ok(row);
    return row;
  };
  assert.ok(byId("cr-sole").source.includes("\r"));
  assert.ok(byId("crlf-sole").source.includes("\r\n"));
  assert.equal(byId("cr-sole").reference, byId("lf-sole").reference);
  assert.equal(byId("entity-cr-sole").reference, byId("lf-sole").reference);
  assert.notDeepEqual(byId("cr-sole").map, byId("lf-sole").map);
  assert.notDeepEqual(byId("crlf-sole").map, byId("lf-sole").map);
  assert.notEqual(byId("nbsp-sole").reference, byId("lf-sole").reference);
  // Provider location objects have class prototypes and undefined optional fields.
  // Compare the exact complete JSON transport, without changing any input bytes.
  assert.equal(JSON.stringify(observed, null, 2) + "\n", bytes.toString("utf8"));
});
