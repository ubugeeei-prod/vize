import assert from "node:assert/strict";
import { resolvePreservedDynamicAttributeSnapshot } from "./formatter-dynamic-attribute-snapshot.ts";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./manifest.mjs";
import { currentSourcePath } from "../../.x/support/source-layout-relocations.ts";
import { validateRootCommentSnapshotTransition } from "./formatter-root-comment-reference.ts";
import { resolvePreservedLayoutSource } from "./formatter-history-layout-artifact.ts";
import {
  resolvePreservedJsonLayoutSource,
  validatePreservedJsonLayoutWitness,
} from "./formatter-json-layout-source.ts";
import { stripRust } from "../../.x/support/compat/next/lib/rust-source.ts";
import {
  resolveSoleChildVueSource,
  validateSoleChildVueWitness,
} from "./formatter-sole-child-width-reference.mjs";

// This is an assertion-only source witness, never a formatter output oracle.
// The original pins remain authoritative. `currentSha256` records the owner at
// the time it was preserved; later edits only need the preserved functions.
export const PRESERVED_FORMATTER_SOURCE = {
  owner: "formatter/formatter/tests/preserve_authored_content.rs",
  originalSha256: "9affca9435fc96cc470bf07840c71ed17844629c3361749484c893269855fa5d",
  currentSha256: "5620350645fbd1a031ac9eba2a77817269e85f07401eae498cf071707feab6e4",
  originalAsset:
    "tests/_fixtures/differential/formatter-history/source-witnesses/preserve_authored_content.cc87.txt",
  revisions: [
    "cc87bb5960ea9e49e82672205df919de58bb4b24",
    "a8cca54e825bf4271af1512c892378bba5e47834",
  ],
} as const;

// name, original raw function SHA256, current raw function SHA256, full .snap SHA256
const FUNCTIONS = [
  [
    "keeps_comments_between_and_after_sfc_blocks",
    "ef8af47b00b132abdc9b137e99e19ef7987c045d399b621a5fbfa7985c9a3b1f",
    "88cb019575911921684728fed283dc99f54a78d90e795efd4997de615a0bf7b6",
    "ca59cccb7ee266e4e01557ffaf5b4e546fe2f63605a42ce252f3c780a59fde1e",
  ],
  [
    "comments_follow_their_block_when_sfc_blocks_are_sorted",
    "80c65f0d790c09d7b7b28470cf6eac22d60bfb1b29de5955e35666e1e2523e72",
    "73ee81b3a0efb9c905d7dc20336bf91c07d86a4dd3710935d7bfd4c0c7e93d26",
    "dccd8e1e79fdaa03448f4225b7a77d0e669d6faf291eb6e84553141dd689f75d",
  ],
  [
    "retains_authored_css_color_spellings",
    "ae191cfc05fd31ed38e73a1b7762919923dadb7d4e1bb10098019974c02b55fc",
    "3a39a25742ce3dc0c9be4350deb98dfb3a8dd230a1d60e4e9798129b7a9f1066",
    "05fb7592a7fd31b0e0f20e0c9623a0d825e473a2ae57ff3a5691d79e454ba0ac",
  ],
  [
    "retains_color_functions_and_hex_without_touching_strings_or_urls",
    "5f25c9ba09e658927d57fae21cae1bd7a4f2a914baabe536c08417c6e2a631b8",
    "95f60ba293ee24bcb27087f13cb08d7df0906d4a2dff1f8361a0e2b2ba8e13a9",
    "626b0aeb37b8109151dff71639fb07dc99dafad4081dbedd9fbb0815310a4e3b",
  ],
  [
    "retains_authored_css_color_spellings_in_sfc",
    "cacbb449c8728b44229fe57ce9641d83cb21b519bc992f8f9d7054c6e7e02486",
    "260697cac771272786635a79cd2e666bc5de174303f13ef4cb304f9f54719939",
    "38b4ce1771b8785718419c110bf31d7be105f9a816b8d8ed3443adf8630b195c",
  ],
  [
    "css_formatting_keeps_media_features_values_and_nested_selectors",
    "3f6a9b403d26482dd668c08f659cde0410a27e2b732015926938dde1b412a828",
    "3143dfb478b430951ae7b350ca61045b1ab7d9f0099cc12685d86909c9bc258a",
    "d59b63ac9aaad5f9d805c65ba897e93b8513310b077216bf95ddbf935bf75668",
  ],
  [
    "scoped_css_keeps_implicit_nested_selectors",
    "4723f6a59d2b7f834abec08279909191159a4090f495d32f456cf10f3bdd0c4e",
    "b9b84fa951043112fa376877cee3ffe905e2c5493c5ceb5b9967fa10570958f6",
    "59f31e1dc13682017f46fe95c31955c56838ca4a1fc7fc4dd26610e876b410f0",
  ],
  [
    "css_comment_keeps_preceding_blank_line",
    "1b991a9ea3143da526eb1a82b585548ccdf641174e5afec33fe55f54c76df070",
    "7d832daebe9b908cf70ab0871b93188559c9a8c413c71287884d9640369cd588",
    "d0c318d7b79e25db06262dff1e3d45e667fecd3ef48a038ed93657251a0a798b",
  ],
] as const;

export function retainedFormatterFunction(bytes: Buffer, name: string) {
  const source = bytes.toString("utf8");
  assert(Buffer.from(source).equals(bytes), "Rust law source must be lossless UTF-8");
  const clean = stripRust(source);
  const pattern = new RegExp(`\\bfn ${name}\\(\\)\\s*\\{`, "g");
  const match = pattern.exec(clean);
  assert(match, "retained Rust law is missing");
  assert.equal(pattern.exec(clean), null, "ambiguous Rust law");
  const open = clean.indexOf("{", match.index);
  let end = open + 1;
  let depth = 1;
  while (depth && end < clean.length) {
    if (clean[end] === "{") depth++;
    else if (clean[end] === "}") depth--;
    end++;
  }
  assert.equal(depth, 0, "unterminated Rust law");
  // Masking finds syntax boundaries only. Compare every original authored byte.
  return Buffer.from(source.slice(match.index, end));
}

function sourceBytes(root: string, relative: string) {
  const resolved = fs.realpathSync(path.resolve(root, currentSourcePath(relative)));
  const contained = path.relative(fs.realpathSync(root), resolved);
  assert(contained && !contained.startsWith("..") && !path.isAbsolute(contained));
  return fs.readFileSync(resolved);
}

function preservedSource(root: string, originalSha256: string) {
  const authority = PRESERVED_FORMATTER_SOURCE;
  assert.equal(originalSha256, authority.originalSha256, "original preserved owner pin changed");
  const current = sourceBytes(root, authority.owner);
  const currentHash = sha256(current);
  if (currentHash === authority.originalSha256) return current;
  // Later edits to the live owner are ordinary work; each preserved function is
  // still compared below.
  const original = sourceBytes(root, authority.originalAsset);
  assert.equal(original.length, 3907, "original preserved owner bytes changed");
  assert.equal(sha256(original), authority.originalSha256, "original preserved owner changed");
  const macro = "    insta::assert_snapshot!(formatted);";
  for (const [name, originalHash, currentFunctionHash, snapshotHash] of FUNCTIONS) {
    const before = retainedFormatterFunction(original, name);
    const after = retainedFormatterFunction(current, name);
    assert.equal(sha256(before), originalHash, "original preserved function changed");
    assert.equal(sha256(after), currentFunctionHash, "current preserved function changed");
    const split = before.toString().split(macro);
    assert.equal(split.length, 2, "original snapshot assertion changed");
    assert(after.toString().startsWith(split[0]!), "original input/options prefix changed");
    assert(after.toString().endsWith(split[1]!), "original fixed-point suffix changed");
    const snapshot = sourceBytes(
      root,
      `formatter/formatter/tests/snapshots/preserve_authored_content__${name}.snap`,
    );
    if (!validateRootCommentSnapshotTransition(root, name, snapshot, snapshotHash)) {
      assert.equal(sha256(snapshot), snapshotHash, "preserved snapshot bytes changed");
    }
  }
  return original;
}

export function resolvePreservedFormatterSource(
  root: string,
  artifact: { path: string; sha256: string },
) {
  const dynamic = resolvePreservedDynamicAttributeSnapshot(root, artifact);
  if (dynamic) return dynamic;
  const child = resolveSoleChildVueSource(root, artifact);
  if (child) return child;
  const json = resolvePreservedJsonLayoutSource(root, artifact);
  if (json) return json;
  const layout = resolvePreservedLayoutSource(root, artifact);
  if (layout) return layout;
  if (artifact.path !== PRESERVED_FORMATTER_SOURCE.owner) return null;
  return preservedSource(root, artifact.sha256);
}

export function validatePreservedFormatterWitness(
  root: string,
  entry: { path: string; sha256: string; revisions: string[] },
  name: string,
) {
  if (validateSoleChildVueWitness(root, entry, name)) return true;
  if (validatePreservedJsonLayoutWitness(root, entry, name)) return true;
  if (entry.path !== PRESERVED_FORMATTER_SOURCE.owner) return false;
  assert.deepEqual(
    entry.revisions,
    [...PRESERVED_FORMATTER_SOURCE.revisions],
    "original preserved revisions changed",
  );
  assert(
    FUNCTIONS.some(([registered]) => registered === name),
    "unregistered preserved function",
  );
  preservedSource(root, entry.sha256);
  return true;
}
