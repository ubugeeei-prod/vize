/** Invert the TSX prop check of `$ComponentInstanceFor` before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const jsxRequiredKeysRecord = "tests/_fixtures/tooling/jsx-required-keys.json";
export const jsxRequiredKeysRecordSha256 =
  "f4857f6cbe4e05c1d21d17472a652917cfffcc2f9aa9cd6065e3efde3c8611d7";

type Identity = { bytes: number; sha256: string };
type Hunk = { before: string; after: string };
interface Transition {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Array<{ path: string; before: Identity; after: Identity; hunks: Hunk[] }>;
  generatedEdits: Hunk[];
}

const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

let record: Transition | undefined;
function load(): Transition {
  if (record) return record;
  const raw = readFileSync(
    new URL(`../../../../${jsxRequiredKeysRecord}`, import.meta.url),
    "utf8",
  );
  assert.equal(
    identity(raw).sha256,
    jsxRequiredKeysRecordSha256,
    "immutable JSX required keys transition",
  );
  const parsed = JSON.parse(raw) as Transition;
  assert.equal(parsed.schema, "vize.jsxRequiredKeysSource.v1");
  assert.deepEqual(parsed.credit, { compiled: false, native: false, performance: false });
  record = parsed;
  return parsed;
}

/**
 * The exact pre-rewrite bytes of a recorded helper's current image. Older
 * images pass through; the layers below authenticate them.
 */
export function beforeJsxRequiredKeys(path: string, current: string): string {
  const file = load().files.find((entry) => entry.path === path);
  if (!file || identity(current).sha256 !== file.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), file.after.bytes, `JSX required keys helper: ${path}`);
  for (const hunk of file.hunks) {
    assert.equal(current.split(hunk.after).length, 2, `JSX required keys hunk: ${path}`);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), file.before, `JSX required keys predecessor: ${path}`);
  return current;
}

/** The canonical helper edit, as generated outputs embed it. */
export function jsxRequiredKeysHelperEdit(): Hunk {
  const file = load().files.find(
    (entry) => entry.path === "crates/vize_canon/src/virtual_ts/component_prop_helpers.txt",
  );
  assert.ok(file);
  assert.equal(file.hunks.length, 1);
  return file.hunks[0]!;
}

/** Advance a preamble image across the helper edit; it must hold the edited text once. */
export function applyJsxRequiredKeysIn(previous: string): string {
  const edit = jsxRequiredKeysHelperEdit();
  assert.equal(previous.split(edit.before).length, 2, "JSX required keys predecessor text");
  return previous.replace(edit.before, () => edit.after);
}

/** Inverse of {@link applyJsxRequiredKeysIn}. */
export function beforeJsxRequiredKeysIn(current: string): string {
  const edit = jsxRequiredKeysHelperEdit();
  assert.equal(current.split(edit.after).length, 2, "JSX required keys current text");
  return current.replace(edit.after, () => edit.before);
}

/** The recorded current identity of a helper, if this layer owns it. */
export function jsxRequiredKeysAfter(path: string): Identity | undefined {
  return load().files.find((entry) => entry.path === path)?.after;
}

/** The declaration helper export list edit, as emitted declaration outputs carry it. */
export function jsxRequiredKeysGeneratedEdits(): Hunk[] {
  const edits = load().generatedEdits;
  assert.equal(edits.length, 1);
  return edits;
}

/** The export list edit of an editor module that keeps the helpers module-local. */
export const jsxRequiredKeysOwnerExportEdit: Hunk = {
  before: "$ComponentFallthroughProps, $RelaxedDynamicUnionExtra };",
  after: "$ComponentFallthroughProps };",
};
