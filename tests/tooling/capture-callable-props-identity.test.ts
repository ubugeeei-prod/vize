import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { retainUnitCaptures } from "../../tools/support/compat/github/capture-callable-props-packets.ts";
import {
  sourceBoundary,
  unitCaptureDirectory,
} from "../../tools/support/compat/github/capture-callable-props-source.ts";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function environment() {
  const before = [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT];
  process.env.GITHUB_RUN_ID = "123";
  process.env.GITHUB_RUN_ATTEMPT = "1";
  return () => {
    for (const [index, key] of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"].entries()) {
      const value = before[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}
function packet(eventSha: string) {
  const input = {
    entry: "generate_virtual_ts_with_offsets",
    options: "VirtualTsOptions::default()",
    script: "const value = 1;",
    scriptOffset: 0,
    template: "<div>{{ value }}</div>",
    templateOffset: 0,
  };
  const code = "declare const value: number;\n";
  return {
    schema: "vize.canon.current-unit-projection.v1",
    qualification: false,
    source: {
      head: eventSha,
      compiledHead: eventSha,
      runId: "123",
      runAttempt: "1",
      unitPath: "crates/vize_canon/src/virtual_ts/loose_is_listener_tests.rs",
      unitSha256: hash("frozen unit source"),
      captureSha256: hash("frozen capture source"),
    },
    binary: { sha256: hash("binary fixture") },
    input,
    inputSha256: hash(JSON.stringify(input)),
    code,
    codeBytes: Buffer.byteLength(code),
    codeSha256: hash(code),
  };
}

test("raw event identity stays distinct from product Git identity without rewriting packets", (t) => {
  const restore = environment();
  t.after(restore);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "callable-identity-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const product = "a".repeat(40);
  for (const event of [product, "b".repeat(40)]) {
    const directory = unitCaptureDirectory(root, event);
    assert.equal(
      directory,
      path.join(root, "target/nextest/full/canon-unit-projections", `123-1-${event}`),
    );
    const value = packet(event),
      raw = JSON.stringify(value, null, 2) + "\n",
      name = `${value.inputSha256}-1.json`,
      destination = path.join(root, `retained-${event}`);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, name), raw);
    assert.deepEqual(
      retainUnitCaptures({
        directory,
        before: [],
        destination,
        expectedCount: 1,
        productSource: product,
        eventSha: event,
        binarySha256: value.binary.sha256,
        unitSha256: value.source.unitSha256,
        captureSha256: value.source.captureSha256,
      }),
      [value.code],
    );
    assert.equal(fs.readFileSync(path.join(destination, name), "utf8"), raw);
    const roles: unknown = JSON.parse(
      fs.readFileSync(path.join(destination, "identity-roles.json"), "utf8"),
    );
    assert(roles && typeof roles === "object" && "expectedProductSha" in roles);
    assert.equal(roles.expectedProductSha, product);
    assert("expectedEventSha" in roles && roles.expectedEventSha === event);
  }
  assert.throws(() => unitCaptureDirectory(root, "foreign"));
  assert.throws(
    () => sourceBoundary(fileURLToPath(new URL("../../", import.meta.url)), "f".repeat(40)),
    /wrong-source/u,
    "a valid event receipt cannot bypass actual product Git admission",
  );
});

test("foreign event compile environment binary or included sources refuse after raw retention", (t) => {
  const restore = environment();
  t.after(restore);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "callable-identity-refusal-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const event = "b".repeat(40),
    original = packet(event);
  const mutations = [
    (value: typeof original) => {
      value.source.head = "c".repeat(40);
    },
    (value: typeof original) => {
      value.source.compiledHead = "c".repeat(40);
    },
    (value: typeof original) => {
      value.binary.sha256 = "0".repeat(64);
    },
    (value: typeof original) => {
      value.source.unitSha256 = "0".repeat(64);
    },
    (value: typeof original) => {
      value.source.captureSha256 = "0".repeat(64);
    },
    (value: typeof original) => {
      value.source.runId = "999";
    },
    (value: typeof original) => {
      value.source.runAttempt = "2";
    },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const value = structuredClone(original);
    mutate(value);
    const directory = path.join(root, `source-${index}`),
      destination = path.join(root, `retained-${index}`),
      raw = JSON.stringify(value) + "\n",
      name = `${value.inputSha256}-1.json`;
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, name), raw);
    assert.throws(() =>
      retainUnitCaptures({
        directory,
        before: [],
        destination,
        expectedCount: 1,
        productSource: "a".repeat(40),
        eventSha: event,
        binarySha256: original.binary.sha256,
        unitSha256: original.source.unitSha256,
        captureSha256: original.source.captureSha256,
      }),
    );
    assert.equal(fs.readFileSync(path.join(destination, name), "utf8"), raw);
  }
});
