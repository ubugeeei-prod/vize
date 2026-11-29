/** Invert only the authenticated #13689 source revisions before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeComponentIntersectionLayoutSource } from "./component-intersection-layout-transition.ts";

type Identity = { bytes: number; sha256: string; wholeUtf8: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: Array<{ before: string; after: string }>;
};
export type ComponentIntersectionSourceRecord = {
  schema: string;
  issue: number;
  pullRequest: number;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
};

// Latest first: each inverse is applied before the source record it extends.
const records = [
  [
    "component-helper-checked-reads-13689-source.json",
    "vize.componentHelperCheckedReadsSource.v1",
    "cfca61052cc2d119f59f5c0c7193cc59fc1c866f6e09f19487e3fb9c588539f6",
  ],
  [
    "component-self-operand-13689-source.json",
    "vize.componentSelfOperandSource.v1",
    "d6730d957b5e34827a6383a5e5383fb989484c45a01a6f5f7520c94ab3c73259",
  ],
  [
    "summary-component-helper-hygiene-13689-source.json",
    "vize.summaryComponentHelperHygieneSource.v1",
    "c679c9bdd47e7b4984ca5c4d253a2b415d1cc6c8b32367a8bc6e79b6f618953f",
  ],
  [
    "inline-component-helper-hygiene-13689-source.json",
    "vize.inlineComponentHelperHygieneSource.v1",
    "eb6e17bdef7f08a3c3ccdb1ed9a75a05b7add7ba04de97ec2796113968ebbf8c",
  ],
  [
    "component-intersection-props-13689-source.json",
    "vize.componentIntersectionPropsSource.v1",
    "1ddef17b8bda2365094b945b14cb9a9257f8b734894f21b87c5b2d0341723e22",
  ],
] as const;

const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

function authenticate(text: string, expected: Identity): void {
  assert.deepEqual(identity(text), { bytes: expected.bytes, sha256: expected.sha256 });
  assert.equal(text, expected.wholeUtf8);
}

function inverse(text: string, entry: Entry): string {
  authenticate(text, entry.after);
  for (const hunk of entry.hunks) {
    assert.notEqual(hunk.after, "");
    assert.notEqual(hunk.before, hunk.after);
    assert.equal(text.split(hunk.after).length, 2, `one authenticated hunk: ${entry.path}`);
    text = text.replace(hunk.after, () => hunk.before);
  }
  authenticate(text, entry.before);
  return text;
}

let loaded: ComponentIntersectionSourceRecord[] | undefined;

/** Immutable source evidence only; this grants no native, compiled or performance credit. */
function loadRecords(): readonly ComponentIntersectionSourceRecord[] {
  return (loaded ??= records.map(([name, schema, digest]) => {
    const raw = readFileSync(
      new URL(`../../../../tests/_fixtures/tooling/${name}`, import.meta.url),
      "utf8",
    );
    assert.equal(identity(raw).sha256, digest, `immutable source record: ${name}`);
    const record = JSON.parse(raw) as ComponentIntersectionSourceRecord;
    assert.equal(record.schema, schema);
    assert.equal(record.issue, 13689);
    assert.equal(record.pullRequest, 13912);
    assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
    assert.ok(record.files.length > 0);
    assert.equal(new Set(record.files.map((entry) => entry.path)).size, record.files.length);
    for (const entry of record.files) {
      authenticate(entry.before.wholeUtf8, entry.before);
      authenticate(entry.after.wholeUtf8, entry.after);
      assert.equal(inverse(entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
    }
    return record;
  }));
}

/** A caller may inspect the evidence but cannot mutate the authenticated cache. */
export function componentIntersectionSourceRecords(): readonly ComponentIntersectionSourceRecord[] {
  return structuredClone(loadRecords());
}

/**
 * Restore a recognized source image before the unchanged historical inverses.
 * Unknown or historical images remain untouched so their existing owning gate
 * must authenticate them; there is no prefix, regex or partial-body admission.
 */
export function beforeComponentIntersectionSource(path: string, current: string): string {
  current = beforeComponentIntersectionLayoutSource(path, current);
  for (const record of loadRecords()) {
    const entry = record.files.find((entry) => entry.path === path);
    if (entry && identity(current).sha256 === entry.after.sha256) {
      current = inverse(current, entry);
    }
  }
  return current;
}
