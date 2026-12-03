import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  assertAuthoredPieceCompilerSuccessor,
  authoredPieceCompilerSuccessor,
} from "./compiler-authored-piece-successors.ts";
import { compilerPatchSuccessor } from "./compiler-patch-successors.ts";
import type { CompilerOutput } from "./realworld-build-errors.ts";

type OriginalPins = {
  sourceSha256: string;
  formattedSourceSha256: string;
  packetSha256: string;
  codeSha256: string;
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const serialize = (value: CompilerOutput) => JSON.stringify(value, null, 2);

// Formatting moves this one attribute pair. Its indentation belongs to each
// already reviewed printer; no other code or packet field is normalized.
function formatted(output: CompilerOutput, indent: 6 | 8): CompilerOutput {
  const pad = " ".repeat(indent);
  const before = `${pad}target: "_blank",\n${pad}rel: "noopener noreferrer",`;
  const after = `${pad}rel: "noopener noreferrer",\n${pad}target: "_blank",`;
  assert.equal(output.code.split(before).length, 2, "one authored attribute pair required");
  const code = output.code.replace(before, after);
  assert.equal(code.split(after).length, 2);
  assert.equal(code.replace(after, before), output.code, "exact attribute-order inverse");
  return { ...output, code };
}

export function routerFormattedCompilerSuccessor() {
  const patch = compilerPatchSuccessor("vue-router-clean");
  const reviewed = authoredPieceCompilerSuccessor("vue-router-clean");
  // This verifies the imported runtime props and authored-piece printing chain,
  // including the complete original packets and the syntax-node/value proof.
  assertAuthoredPieceCompilerSuccessor("vue-router-clean", reviewed.raw, {
    packetSha256: patch.review.previousSha256,
    codeSha256: patch.review.previousCodeSha256,
  });
  const previous = formatted(patch.current, 8);
  const output = formatted(reviewed.output, 6);
  assert.deepEqual(output, { ...previous, code: output.code });
  assert.deepEqual(previous, { ...output, code: previous.code });
  return { previous, output, raw: serialize(output) };
}

export function assertRouterFormattedCompilerSuccessor(
  actual: string,
  source: { pinned: string; formattedSha256: string },
  pins: OriginalPins,
): void {
  const patch = compilerPatchSuccessor("vue-router-clean");
  assert.equal(pins.sourceSha256, patch.review.inputSha256);
  assert.equal(hash(source.pinned), pins.sourceSha256, "original Router source changed");
  assert.equal(source.formattedSha256, pins.formattedSourceSha256, "formatted source changed");
  const expected = routerFormattedCompilerSuccessor();
  assert.equal(hash(serialize(expected.previous)), pins.packetSha256);
  assert.equal(hash(expected.previous.code), pins.codeSha256);
  assert.equal(
    actual,
    expected.raw,
    `exact complete formatted Router successor required; actual=${hash(actual)}; packetBase64=${Buffer.from(actual).toString("base64")}`,
  );
}
