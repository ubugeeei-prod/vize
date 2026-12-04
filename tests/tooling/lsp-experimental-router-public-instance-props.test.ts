/** Authenticate the readonly-prop successor without recapturing protocol answers. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { custody, generatedGolden } from "./support/lsp/experimental-router-goldens.ts";
import { beforeReadonlyPublicProps } from "../_helpers/public-instance-props-output-transition.ts";
import { lazyConstructorReturnExpectedPredecessor } from "./support/lsp/experimental-router-lazy-constructor-return.ts";
import { publicInstancePropsPredecessor } from "./support/lsp/experimental-router-public-instance-props.ts";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const raw = fs.readFileSync(path.join(custody, "public-instance-props.json"));
assert.equal(sha(raw), "6d3bc872b7fa0c780de23bb7a95d35b017941b1dbec68e30bcf3fdaee98fbeb7");
const receipt = JSON.parse(raw.toString());

test("all six complete router outputs retain their authenticated historical ancestry", () => {
  assert.equal(receipt.entries.length, 6);
  for (const variant of ["lf", "crlf", "explicit"]) {
    const expected = JSON.parse(
      lazyConstructorReturnExpectedPredecessor(custody, variant).toString(),
    );
    for (const kind of ["valid", "invalid"] as const) {
      const entry = expected.generated[kind];
      const bytes = fs.readFileSync(path.join(custody, entry.file));
      const previous = publicInstancePropsPredecessor(custody, entry, bytes);
      assert.equal(beforeReadonlyPublicProps(bytes.toString()), previous.bytes.toString());
      assert.equal(generatedGolden(expected, kind), bytes.toString());
      assert.throws(() =>
        publicInstancePropsPredecessor(custody, entry, Buffer.concat([bytes, Buffer.from("\n")])),
      );
    }
  }
});

test("every complete router request, response and diagnostic packet remains unchanged", () => {
  assert.equal(receipt.expectedPackets.length, 3);
  for (const packet of receipt.expectedPackets) {
    const read = (entry: { file: string; bytes: number; sha256: string }) => {
      const bytes = /^(lf|crlf|explicit)\.expected\.json$/u.test(entry.file)
        ? lazyConstructorReturnExpectedPredecessor(custody, entry.file.split(".")[0]!)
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
      assert.equal(entry.previous.file, previousGenerated[kind].file);
      assert.equal(entry.previous.sha256, previousGenerated[kind].sha256);
    }
  }
});
