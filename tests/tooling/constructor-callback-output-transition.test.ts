import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { beforeBoundCallbackProps } from "../_helpers/bound-props-output-transition.ts";

const fixture = new URL("../_fixtures/tooling/constructor-callback-props/", import.meta.url);
const current = fs.readFileSync(new URL("current.ts.txt", fixture), "utf8");
const previous = fs.readFileSync(new URL("previous.ts.txt", fixture), "utf8");
const receipt = JSON.parse(fs.readFileSync(new URL("receipt.json", fixture), "utf8")) as {
  previous: { bytes: number; sha256: string };
  current: { bytes: number; sha256: string };
};
const identity = (source: string) => ({
  bytes: Buffer.byteLength(source),
  sha256: createHash("sha256").update(source).digest("hex"),
});

test("the captured constructor callback projection restores the published predecessor", () => {
  assert.deepEqual(identity(current), {
    bytes: receipt.current.bytes,
    sha256: receipt.current.sha256,
  });
  assert.deepEqual(identity(previous), {
    bytes: receipt.previous.bytes,
    sha256: receipt.previous.sha256,
  });
  assert.equal(beforeBoundCallbackProps(current), previous);
  assert.equal(beforeBoundCallbackProps(previous), previous);
});

test("authored types and string copies receive no constructor byte restoration", () => {
  const authored = `type __vize_props_bound_10_ctor = string;\nconst example = ${JSON.stringify(current)};\n`;
  assert.equal(beforeBoundCallbackProps(authored), authored);
  assert.equal(beforeBoundCallbackProps(authored + current), authored + previous);
});

test("changed or incomplete constructor witnesses cannot restore historical bytes", () => {
  for (const changed of [
    current.replace(
      "1 extends __vize_props_bound_10_length",
      "7 extends __vize_props_bound_10_length",
    ),
    current.replace("extends true ? typeof ASelect : any", "extends true ? typeof Other : any"),
    current.replace("const __vize_props_instance_10 =", "const other_instance ="),
  ]) {
    assert.notEqual(changed, current);
    assert.throws(() => beforeBoundCallbackProps(changed));
  }
});
