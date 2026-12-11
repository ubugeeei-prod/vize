/** Preserve the complete constructor producer before its declaration-only export. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeComponentDisplayNames } from "./component-display-names-transition.ts";
import { beforeNamedComponent } from "./named-component-transition.ts";
import { reviewedSource } from "./reviewed-source.ts";

export const constructorExportSource =
  "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs";
const beforeSha = "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4";
const afterSha = "f9c47594188ccf5ecd8c18e4f7c2e925ee02bc16bd4e92b2a7f6a61fcd043a4b";
const additions = [
  `    /// Declarations will be emitted from this program.
    pub(super) declaration_names: bool,
`,
  `        // Declaration consumers can name the signature instead of recursively
        // serializing its conditional return through every registered child.
        if aliases.declaration_names
            && aliases.hoist_shared_preamble
            && aliases.has_authored_default
            && !aliases.named_component_export
        {
            ts.push_str("export ");
        }
`,
];
const sha = (source: string) => createHash("sha256").update(source).digest("hex");

export function beforeLazyPublicReturn(path: string, current: string): string {
  if (path !== constructorExportSource) return current;
  current = beforeComponentDisplayNames(path, current);
  const read = (name: string) =>
    readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8");
  const raw = read("tests/_fixtures/tooling/lazy-constructor-return-public-props.json");
  assert.equal(sha(raw), "0566cacffe4965f3615f0fb92a1ca0581c3f52e4c7d24ee09e4f8737d7750d7d");
  const record = JSON.parse(raw) as {
    source: string;
    frozen: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  };
  assert.equal(record.source, path);
  if (sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  for (const hunk of record.hunks) {
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(current, read(record.frozen));
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}

function beforeLazyReturn(path: string, current: string): string {
  if (path !== constructorExportSource) return current;
  const read = (name: string) =>
    readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8");
  const raw = read("tests/_fixtures/tooling/lazy-constructor-return.json");
  assert.equal(sha(raw), "a0a6eb09cbb5baa763e7f46d8e2ae4fd7f5a71a31d5a1c14b94e0f3f6f6fbe29");
  const record = JSON.parse(raw) as {
    source: string;
    frozen: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  };
  assert.equal(record.source, path);
  if (sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  for (const hunk of record.hunks) {
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(current, read(record.frozen));
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}

function beforePublicProps(path: string, current: string): string {
  if (path !== constructorExportSource) return current;
  const read = (name: string) =>
    readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8");
  const raw = read("tests/_fixtures/tooling/public-instance-props.json");
  assert.equal(sha(raw), "d6055ff67dc8ce14c6e50877395e6c890c0f404276f882f7af416706525ebd4b");
  const record = JSON.parse(raw) as {
    source: string;
    frozen: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  };
  assert.equal(record.source, path);
  if (sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  for (const hunk of record.hunks) {
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(current, read(record.frozen));
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}

function predecessor(): string {
  const source = readFileSync(
    new URL(`../../../../tests/_fixtures/byte-custody/${constructorExportSource}`, import.meta.url),
    "utf8",
  );
  assert.equal(Buffer.byteLength(source), 12_480);
  assert.equal(sha(source), beforeSha, "complete frozen constructor producer");
  return source;
}

/** New source must invert to every original byte; older layers keep their own pins. */
export function beforeConstructorExport(path: string, current: string): string {
  current = beforeLazyPublicReturn(path, current);
  current = beforePublicProps(path, current);
  current = beforeLazyReturn(path, current);
  current = beforeNamedComponent(path, current);
  if (path !== constructorExportSource || sha(current) !== afterSha) return current;
  let previous = current;
  for (const addition of additions) {
    assert.equal(previous.split(addition).length, 2, "one declaration-only constructor export");
    previous = previous.replace(addition, "");
  }
  assert.equal(previous, predecessor(), "the constructor signature and all branches stay exact");
  return previous;
}

/** Historical admissions read their frozen producer rather than the changed file. */
export function readHistoricalConstructorSource(relative: string): string {
  if (relative === `../../../../${constructorExportSource}`) return predecessor();
  return readFileSync(reviewedSource(relative.replace("../../../../", "")), "utf8");
}
