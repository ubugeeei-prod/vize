/** Independent ordinary-signature law; complete normal CLI packets stay unreviewed. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, array, object, parseJson, sha, string } from "./protocol.ts";
import type { Packet } from "./protocol.ts";
export function verifySdkDiagnosticLaw(actual: Packet, receiptSha256: string): void {
  const file = path.join(ROOT, "oracles/sdk-public-consumer-reference-ts6.json"),
    bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), receiptSha256);
  const receipt = object(parseJson(bytes.toString("utf8")));
  assert.equal(receipt.kind, "independent-role-invariant-ordinary-call-signature-reference");
  assert.deepEqual(receipt.applicableRoles, ["base", "head"]);
  assert.deepEqual(receipt.futureSources, { base: null, head: null });
  assert.deepEqual(receipt.credit, { normalCli: false, native: false, performance: false });
  const reference = object(receipt.reference);
  assert.equal(reference.containsSdkImport, false);
  assert.equal(reference.copiedSdkHelper, false);
  assert.equal(sha(fs.readFileSync(path.join(ROOT, string(reference.path)))), reference.sha256);
  for (const value of array(receipt.fixtureFiles)) {
    const row = object(value);
    assert.equal(
      sha(fs.readFileSync(path.join(ROOT, "inputs/sdk-prop-checker-consumer", string(row.path)))),
      row.sha256,
    );
  }
  assert.equal(object(receipt.typescript).version, "6.0.3");
  assert.equal(object(receipt.vue).version, "3.6.0-beta.10");
  const diagnostics = array(receipt.diagnostics).map((value) => {
    const row = object(value);
    assert.equal(row.file, "src/sdk-consumer.ts");
    assert.equal(row.code, 2322);
    assert.equal(row.severity, 1);
    assert.equal(row.message, "Type 'number' is not assignable to type 'string'.");
    return `error:${row.line}:${row.column} [TS2322] ${row.message}`;
  });
  assert.equal(diagnostics.length, 3);
  assert.deepEqual(actual.files, [
    { file: "src/App.vue", diagnostics: [] },
    { file: "src/sdk-consumer.ts", diagnostics },
  ]);
  assert.equal(actual.errorCount, 3);
  assert.equal(actual.warningCount, 0);
}
