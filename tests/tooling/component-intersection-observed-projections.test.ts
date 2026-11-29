import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, root), "utf8");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const raw = read("tests/_fixtures/tooling/component-intersection-observed-projections-13689.json");
assert.equal(hash(raw), "8eb9a0e997b055bcfcc9e70e4f7a102fb412b38d4309ecaa7237d01a18d0d508");
const record = JSON.parse(raw);
type Entry = {
  name: string;
  preservedPath: string;
  before: Identity;
  after: Identity;
  edits: Array<{ before: string; after: string; count: number }>;
};
type Identity = { bytes: number; sha256: string; wholeUtf8: string };
function authenticate(text: string, identity: Identity) {
  assert.equal(Buffer.byteLength(text), identity.bytes);
  assert.equal(hash(text), identity.sha256);
  assert.equal(text, identity.wholeUtf8);
}
function restore(entry: Entry, current: string) {
  authenticate(current, entry.after);
  for (const edit of entry.edits) {
    assert.ok(edit.after.length);
    assert.equal(current.split(edit.after).length - 1, edit.count);
    current = current.replaceAll(edit.after, edit.before);
  }
  authenticate(current, entry.before);
  return current;
}

void test("the two actual native observations preserve the complete original unit fixtures", () => {
  assert.equal(record.schema, "vize.componentIntersectionObservedProjection.v1");
  assert.equal(record.sourceHead, "e9278f773f573b462bb81b2bef57cb666b413f12");
  assert.equal(record.compiledHead, "3e6cbb461d5f3b0e2086e24b81b1b976e1d92cb5");
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    record.files.map((entry: Entry) => entry.name),
    ["loose-targets", "split-script"],
  );
  for (const entry of record.files as Entry[]) {
    authenticate(read(entry.preservedPath), entry.before);
    assert.equal(restore(entry, entry.after.wholeUtf8), read(entry.preservedPath));
    assert.ok(!entry.after.wholeUtf8.includes("__vize_emit_instance_"));
    for (const changed of [
      entry.after.wholeUtf8 + "\n",
      entry.after.wholeUtf8 + entry.after.wholeUtf8,
      ...entry.edits.map((edit) => entry.after.wholeUtf8.replace(edit.after, "")),
    ]) {
      assert.throws(() => restore(entry, changed));
    }
  }
});

void test("every projection edit is independently derived from the original source-owned family", () => {
  const source = JSON.parse(
    read("tests/_fixtures/tooling/component-intersection-props-13689-source.json"),
  );
  const lines = source.compiledPreamble.after.wholeUtf8.split(/(?<=\n)/u);
  const start = lines.findIndex((line: string) => line.includes("type $PublicInstanceProps"));
  const end = lines.findIndex((line: string) => line.includes("type $ComponentUsageProps"));
  const inline = lines
    .slice(start, end + 1)
    .map((line: string) => "  " + line.replace(/^export /u, ""))
    .join("");
  assert.equal(Buffer.byteLength(inline), 2177);
  const owner = read("crates/vize_canon/src/virtual_ts/generator/component_export.rs")
    .split("fn emit_component_self_type(")[1]!
    .split("/// The public names")[0]!;
  const template = JSON.parse(owner.match(/\*ts,\s*("(?:[^"\\]|\\.)*")/u)![1]!);
  const self = template
    .replaceAll("{{", "\u0001")
    .replaceAll("}}", "\u0002")
    .replaceAll(
      "{raw}",
      "$ComponentInstance extends { readonly __vizeRawProps?: infer __P } ? __P : unknown",
    )
    .replaceAll("{props_ref}", "Props")
    .replaceAll("{owned_setup_keys}", "")
    .replaceAll("\u0001", "{")
    .replaceAll("\u0002", "}");
  assert.equal(Buffer.byteLength(self), 198);
  const [loose, split] = record.files as Entry[];
  assert.deepEqual(loose!.edits, [
    { before: "", after: self, count: 1 },
    { before: "", after: inline, count: 1 },
    { before: "$ComponentRawProps<", after: "$ComponentUsageProps<", count: 10 },
  ]);
  assert.deepEqual(split!.edits, [{ before: "", after: self, count: 1 }]);
});

void test("the complete public Instance successor preserves every diagnostic, count and anchor", () => {
  const base =
    "crates/vize_maestro/tests/davinci_ts40_projection_support/fixtures/public-instance-options-api-slots/";
  const raw = read(base + "successor-component-intersection-13689/receipt.json");
  assert.equal(hash(raw), "253d96426ae5e15e2db4a3653fa00b46cbba530d742311ba4cf759c9818b9e57");
  const receipt = JSON.parse(raw);
  const before = read(base + receipt.predecessor.path);
  const after = read(base + receipt.successor.path);
  for (const [text, identity] of [
    [before, receipt.predecessor],
    [after, receipt.successor],
  ]) {
    assert.equal(Buffer.byteLength(text), identity.bytes);
    assert.equal(hash(text), identity.sha256);
  }
  assert.deepEqual(receipt.delta, {
    canonGeneratedTextBytes: 198,
    contentMapperGeneratedTextBytes: 558,
    maestroGeneratedTextBytes: 198,
    contentMapperMappings: 0,
    contentMapperAuthoredHits: 0,
  });
  const stable = (text: string) =>
    text
      .split("\n")
      .filter((line) => !/^(text|pre-rewrite-text|import-source-map-probes)=/u.test(line))
      .map((line) =>
        /^(mappings|semantic-links|authored-hits)=/u.test(line) ? line.split(":")[0] : line,
      );
  assert.deepEqual(stable(after), stable(before));
  const snap = read(
    "crates/vize_maestro/tests/snapshots/davinci_ts40_projection__davinci_ts40__options-api-slots__default.snap",
  );
  assert.equal(snap.split("\n---\n")[1], after);
});
