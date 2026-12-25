import { recordedSource } from "../../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { repoRoot } from "../_helpers/tool-commands.ts";
import {
  currentDefaultNativeType,
  previousDefaultNativeType,
} from "../../../.x/support/compat/content-mapper/with-defaults-undefined-transition.ts";
import {
  jsxRequiredKeysGeneratedEdits,
  jsxRequiredKeysHelperEdit,
} from "../../../.x/support/compat/content-mapper/jsx-required-keys-transition.ts";
import {
  jsxUnionSpreadGeneratedEdits,
  jsxUnionSpreadHelperEdit,
} from "../../../.x/support/compat/content-mapper/jsx-union-spread-transition.ts";

import { runtimeSpecifierOutputTransition } from "./declaration-runtime-specifier-output-transition.ts";
import { fallthroughKeyWitnessOutputTransition } from "./declaration-fallthrough-key-witness-output-transition.ts";

type Identity = { sha256: string; bytes: number };
type Output = {
  path: string;
  before: Identity;
  after: Identity;
  edits: Array<{ before: string; after: string }>;
};

const receiptPath =
  "tests/_fixtures/differential/typechecker/declaration-slot-export-own-instance/constructor-noinfer-successor.json";
const receiptBytes = fs.readFileSync(recordedSource(receiptPath));
const identity = (bytes: Buffer | string): Identity => ({
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: Buffer.byteLength(bytes),
});
assert.equal(
  identity(receiptBytes).sha256,
  "f2ebaea450aa812b387d5a712abe427b2b3dcc3d7ebe813b6f6708b6a44e6fa9",
);
const receipt = JSON.parse(receiptBytes.toString("utf8")) as {
  schema: string;
  pullRequest: number;
  qualificationCredit: boolean;
  sourceReceipt: { path: string; sha256: string };
  outputs: Output[];
};
assert.equal(receipt.schema, "vize.declaration-constructor-noinfer-successor.v1");
assert.equal(receipt.pullRequest, 12523);
assert.equal(receipt.qualificationCredit, false);
assert.equal(
  identity(fs.readFileSync(recordedSource(receipt.sourceReceipt.path))).sha256,
  receipt.sourceReceipt.sha256,
);

/**
 * The NoInfer constructor (#12523) successor of a slot-reexport declaration
 * snapshot: the constructor return and the helper imports it names. `inverse`
 * restores the exact predecessor; `forward` replays it.
 */
export function noinferOutputTransition(current: Buffer, direction: "forward" | "inverse"): Buffer {
  // #13179 is newer: undo it before this layer and replay it after.
  // The TSX union-spread source and then its required-key guard are newer
  // still: undo them first, replay them last.
  if (direction === "inverse")
    return noinferOnly(
      withDefaultsUndefined(
        jsxUnionSpread(
          jsxRequiredKeys(
            runtimeSpecifierOutputTransition(
              fallthroughKeyWitnessOutputTransition(current, "inverse"),
              "inverse",
            ),
            "inverse",
          ),
          "inverse",
        ),
        "inverse",
      ),
      direction,
    );
  return fallthroughKeyWitnessOutputTransition(
    runtimeSpecifierOutputTransition(
      jsxRequiredKeys(
        jsxUnionSpread(
          withDefaultsUndefined(noinferOnly(current, direction), "forward"),
          "forward",
        ),
        "forward",
      ),
      "forward",
    ),
    "forward",
  );
}

/** The required-key helper text and export list of a declaration output snapshot, when it holds them. */
function jsxRequiredKeys(current: Buffer, direction: "forward" | "inverse"): Buffer {
  let text = current.toString("utf8");
  const escaped = (value: string) => JSON.stringify(value).slice(1, -1);
  for (const edit of [jsxRequiredKeysHelperEdit(), ...jsxRequiredKeysGeneratedEdits()]) {
    const [from, to] = (
      direction === "forward" ? [edit.before, edit.after] : [edit.after, edit.before]
    ).map(escaped);
    const count = text.split(from!).length - 1;
    if (count === 0) continue;
    assert.equal(count, 1, "one required-key helper declaration");
    assert.equal(text.split(to!).length - 1, 0);
    text = text.replace(from!, () => to!);
  }
  return Buffer.from(text);
}

/**
 * The union-spread helper text and constructor edits of a declaration output
 * snapshot, which holds each output as an escaped JSON string.
 */
function jsxUnionSpread(current: Buffer, direction: "forward" | "inverse"): Buffer {
  let text = current.toString("utf8");
  const escaped = (value: string) => JSON.stringify(value).slice(1, -1);
  const helper = jsxUnionSpreadHelperEdit();
  for (const edit of [helper, ...jsxUnionSpreadGeneratedEdits()]) {
    const [from, to] = (
      direction === "forward" ? [edit.before, edit.after] : [edit.after, edit.before]
    ).map(escaped);
    const count = text.split(from!).length - 1;
    if (edit === helper) assert.ok(count <= 1, "one union-spread helper declaration");
    assert.equal(text.split(to!).length - 1, 0);
    text = text.replaceAll(from!, () => to!);
  }
  return Buffer.from(text);
}

/** The #13179 `$DefaultNativeType` line of a declaration helper output, when it holds one. */
function withDefaultsUndefined(current: Buffer, direction: "forward" | "inverse"): Buffer {
  const [from, to] =
    direction === "forward"
      ? [previousDefaultNativeType, currentDefaultNativeType]
      : [currentDefaultNativeType, previousDefaultNativeType];
  const text = current.toString("utf8");
  const count = text.split(from).length - 1;
  if (count === 0) return current;
  assert.equal(count, 1, "one #13179 declaration line");
  assert.equal(text.split(to).length - 1, 0);
  return Buffer.from(text.replace(from, () => to));
}

function noinferOnly(current: Buffer, direction: "forward" | "inverse"): Buffer {
  const [from, to] =
    direction === "forward" ? (["before", "after"] as const) : (["after", "before"] as const);
  const output = receipt.outputs.find((entry) =>
    isDeepStrictEqualIdentity(identity(current), entry[from]),
  );
  assert.ok(output, "a recorded NoInfer declaration output");
  let text = current.toString("utf8");
  const edits = direction === "forward" ? output.edits : [...output.edits].reverse();
  for (const edit of edits) {
    assert.equal(text.split(edit[from]).length - 1, 1);
    assert.equal(text.split(edit[to]).length - 1, 0);
    text = text.replace(edit[from], () => edit[to]);
  }
  const changed = Buffer.from(text);
  assert.deepEqual(identity(changed), output[to]);
  return changed;
}

function isDeepStrictEqualIdentity(left: Identity, right: Identity): boolean {
  return left.sha256 === right.sha256 && left.bytes === right.bytes;
}
