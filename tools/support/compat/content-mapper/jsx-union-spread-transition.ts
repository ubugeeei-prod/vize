/** Invert the TSX union-spread source parameter of the component constructor before older custody. */
import assert from "node:assert/strict";
import {
  beforeDomPropertySharedTypes,
  beforeDomPropertySharedTypesIn,
} from "./dom-property-shared-types-transition.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeConstructorExport } from "./component-constructor-export-transition.ts";
import { recordedSource } from "./reviewed-source.ts";

export const jsxUnionSpreadRecord = "tests/_fixtures/tooling/jsx-union-spread.json";
export const jsxUnionSpreadRecordSha256 =
  "1e5d9ca8305e72e759203f260140f93cf5bc9201cf387652895ad11b33baffec";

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
  const raw = readFileSync(recordedSource(jsxUnionSpreadRecord), "utf8");
  assert.equal(
    identity(raw).sha256,
    jsxUnionSpreadRecordSha256,
    "immutable JSX union spread transition",
  );
  const parsed = JSON.parse(raw) as Transition;
  assert.equal(parsed.schema, "vize.jsxUnionSpreadSource.v1");
  assert.deepEqual(parsed.credit, { compiled: false, native: false, performance: false });
  record = parsed;
  return parsed;
}

/**
 * The exact pre-rewrite bytes of a recorded helper's current image. Older
 * images pass through; the layers below authenticate them.
 */
export function beforeJsxUnionSpread(path: string, current: string): string {
  current = beforeDomPropertySharedTypes(path, beforeConstructorExport(path, current));
  const file = load().files.find((entry) => entry.path === path);
  if (!file || identity(current).sha256 !== file.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), file.after.bytes, `JSX union spread helper: ${path}`);
  for (const hunk of file.hunks) {
    assert.equal(current.split(hunk.after).length, 2, `JSX union spread hunk: ${path}`);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), file.before, `JSX union spread predecessor: ${path}`);
  return current;
}

/** The canonical helper edit, as generated outputs embed it. */
export function jsxUnionSpreadHelperEdit(): Hunk {
  const file = load().files.find(
    (entry) => entry.path === "crates/vize_canon/src/virtual_ts/component_prop_helpers.txt",
  );
  assert.ok(file);
  assert.equal(file.hunks.length, 1);
  return file.hunks[0]!;
}

/** Advance a preamble image across the helper edit; it must hold the edited text once. */
export function applyJsxUnionSpreadIn(previous: string): string {
  const edit = jsxUnionSpreadHelperEdit();
  assert.equal(previous.split(edit.before).length, 2, "JSX union spread predecessor text");
  return previous.replace(edit.before, () => edit.after);
}

/** Inverse of {@link applyJsxUnionSpreadIn}. */
export function beforeJsxUnionSpreadIn(current: string): string {
  current = beforeDomPropertySharedTypesIn(current);
  const edit = jsxUnionSpreadHelperEdit();
  assert.equal(current.split(edit.after).length, 2, "JSX union spread current text");
  return current.replace(edit.after, () => edit.before);
}

/** The recorded current identity of a helper, if this layer owns it. */
export function jsxUnionSpreadAfter(path: string): Identity | undefined {
  return load().files.find((entry) => entry.path === path)?.after;
}

/**
 * The constructor edits every generated component projection carries, in
 * source order: the `$JsxSource` type parameter and its instance argument.
 */
export function jsxUnionSpreadGeneratedEdits(): Hunk[] {
  const edits = load().generatedEdits;
  assert.equal(edits.length, 2);
  return edits;
}
