/** Undo only the authenticated #14306 helper images before frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

type Identity = { bytes: number; sha256: string };
type Capture = { source: string; runId: number; sourceUri: string };
type ConstantClosure = {
  kind: string;
  owner: string;
  sourceBefore: string;
  sourceAfter: string;
  files: ({ path: string } & Identity)[];
};
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/generic-functional-props-14306.json",
    import.meta.url,
  ),
);
const digest = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
assert.equal(digest(raw), "a98d3780794081729692bec857972105e888e430181a478443423d1726105161");
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  source: { before: string; after: string };
  files: Entry[];
  compiledPreambles: (Entry & { capturedAt: Capture })[];
  observation: { capturedAt: Capture; unchangedConstantClosure: ConstantClosure };
};
assert.equal(record.schema, "vize.genericFunctionalPropsSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
assert.deepEqual(record.source, {
  before: "c773ec34518e1eb325a48efa28cb49c8394ec1e9",
  after: "9d4c24ab2ec8491497ca9dfb966deff4240e0c22",
});
assert.deepEqual(
  record.files.map((row) => row.path),
  [
    "crates/vize/src/commands/content_mapper/helper-abi.json",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
    "npm/cli/scripts/component-raw-prop-exports.ts",
    "npm/cli/virtual-ts-raw-props.d.ts",
    "npm/cli/virtual-ts.d.cts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.ts",
  ],
);
assert.deepEqual(
  record.compiledPreambles.map((row) => row.path),
  [
    "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS",
    "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS",
  ],
);
const capturedAt = {
  source: "5907c9bd575c8a73b1c1c29c4b46379de3410d51",
  runId: 46924847118,
  sourceUri: "https://github.com/ubugeeei-prod/vize/actions/runs/46924847118",
};
assert.deepEqual(record.observation.capturedAt, capturedAt);
for (const row of record.compiledPreambles) assert.deepEqual(row.capturedAt, capturedAt);
const closure = record.observation.unchangedConstantClosure;
assert.equal(closure.kind, "exact-owner-and-literal-include-closure");
assert.equal(closure.owner, "crates/vize_canon/src/virtual_ts/helpers/preamble.rs");
assert.equal(closure.sourceBefore, capturedAt.source);
assert.equal(closure.sourceAfter, record.source.after);

const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: digest(text),
});

function restore(current: string, entry: Entry): string {
  // Unknown and older images remain untouched for their owning historical
  // layer. A matching entire image is the only input this inverse may edit.
  if (digest(current) !== entry.after.sha256) return current;
  assert.deepEqual(identity(current), entry.after);
  for (const hunk of entry.hunks) {
    assert.notEqual(hunk.after, "");
    assert.notEqual(hunk.before, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before);
  return current;
}

export function beforeGenericFunctionalProps(file: string, current: string): string {
  const entry = record.files.find((row) => row.path === file);
  return entry ? restore(current, entry) : current;
}

export function beforeGenericFunctionalPropsIn(current: string): string {
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), current);
}

/** Verify the finite unchanged owner/include closure; this supplies no native credit. */
export function assertGenericFunctionalConstantClosure(read: (file: string) => string): void {
  const owner = read(closure.owner);
  const literalIncludes = [...owner.matchAll(/include_str!\(\s*"([^"\n]+)"\s*\)/gu)].map(
    (row) => row[1]!,
  );
  const macroPaths = [
    ...owner.matchAll(/(?:vue_type_aliases_text|vue_type_helpers_text)!\(\s*"([^"\n]+)"\s*\)/gu),
  ].map((row) => row[1]!);
  const dynamic = [...owner.matchAll(/include_str!\(([^)]*)\)/gu)]
    .map((row) => row[1]!.trim())
    .filter((value) => !value.startsWith('"'));
  assert.deepEqual([...new Set(dynamic)], ["$prop_keys"]);
  const required = [
    ...new Set([
      closure.owner,
      ...[...literalIncludes, ...macroPaths].map((file) =>
        path.posix.normalize(path.posix.join(path.posix.dirname(closure.owner), file)),
      ),
    ]),
  ].sort();
  assert.deepEqual(closure.files.map((row) => row.path).sort(), required);
  for (const file of closure.files)
    assert.deepEqual(identity(read(file.path)), { bytes: file.bytes, sha256: file.sha256 });
}
