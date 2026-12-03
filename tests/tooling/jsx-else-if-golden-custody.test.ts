import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const hash = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const authority = JSON.parse(
  read("tests/_fixtures/differential/jsx/else-if-hydration-14274-golden-successor.json").toString(),
) as {
  restorations: { path: string; sha256: string; sourceCommit: string }[];
  previous: string;
  previousSha256: string;
  successor: string;
  successorSha256: string;
  onlyChange: { before: string; after: string };
};

test("hydration fixes retain all immutable JSX child-value captures and one exact live successor", () => {
  assert.equal(authority.restorations.length, 4);
  for (const row of authority.restorations) {
    assert.equal(row.sourceCommit, "183dfa6521c77870e5431adca07ce5867fb8470a");
    assert.equal(hash(read(row.path)), row.sha256, row.path);
  }
  const before = read(authority.previous);
  const after = read(authority.successor);
  assert.equal(hash(before), authority.previousSha256);
  assert.equal(hash(after), authority.successorSha256);
  assert.equal(before.toString().split(authority.onlyChange.before).length, 2);
  assert.equal(
    before.toString().replace(authority.onlyChange.before, authority.onlyChange.after),
    after.toString(),
    "only the else-if branch shape changes; every other source/output/metadata byte stays exact",
  );
  const rust = read("crates/vize_atelier_jsx/tests/vapor_ssr.rs").toString();
  assert.ok(
    rust.includes(
      '"client_codegen_matrix_when_ssr_is_off_child_values_6890_else_if_hydration_14274"',
    ),
  );
});
