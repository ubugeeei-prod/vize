import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  VAPOR_HANDLER_RECEIVER_CASE as approved,
  newVaporHandlerReceiverCases,
} from "../../tools/support/compat/github/vapor-handler-receiver-fixture.ts";
import { analyzeLegacyFix } from "../../tools/support/compat/github/report-legacy-fix-fixtures.ts";

const manifestPath = "tests/_fixtures/differential/compiler/manifest.json";
const initialManifest = {
  schema: "vize.differential.manifest",
  version: 1,
  product: "compiler",
  cases: [],
};
const registration = JSON.parse(readFileSync(manifestPath, "utf8")).vaporHandlerReceiverCases;
const paths = approved.sources.map(({ path }) => path);

// Discover the admitted merge in the checked-out ancestry instead of relying
// on transient fork commit IDs. The pinned before/after bytes come from the
// introducing commit (or its eventual upstream squash) and the upstream baseline.
const admittedRevision = execFileSync(
  "git",
  [
    "log",
    "--first-parent",
    "-1",
    "--format=%H",
    "-S",
    '"vaporHandlerReceiverCases"',
    "--",
    manifestPath,
  ],
  { encoding: "utf8" },
).trim();
assert.match(admittedRevision, /^[a-f0-9]{40}$/);
const gitBytes = (revision: string, path: string) =>
  execFileSync("git", ["show", `${revision}:${path}`]);
const baselineRevision = "f1b4aab67a4c1e1872dde1a0bcf268846429b597";
const base = new Map(paths.map((path) => [path, gitBytes(baselineRevision, path)]));
const head = new Map<string, Buffer>([
  ...paths.map((path) => [path, gitBytes(admittedRevision, path)] as const),
  ...[approved.input, approved.reference, approved.witness].map(
    ({ path }) => [path, gitBytes(admittedRevision, path)] as const,
  ),
]);

function read(side: "base" | "head", path: string): Buffer | null {
  return (side === "base" ? base : head).get(path) ?? null;
}

function gate(
  current = registration,
  changedPaths: readonly string[] = paths,
  readEvidence = read,
) {
  return analyzeLegacyFix({
    title: "fix(vapor): call inline handlers through raw setup state",
    paths: changedPaths,
    readFile(side, path) {
      if (path !== manifestPath) return readEvidence(side, path);
      return Buffer.from(
        JSON.stringify(
          side === "base"
            ? initialManifest
            : {
                ...initialManifest,
                vaporHandlerReceiverCases: current,
              },
        ),
      );
    },
  }).products[0];
}

test("admit an exact authored Vapor CSR input, render oracle and executable Rust witness", () => {
  assert.deepEqual(gate(), {
    product: "compiler",
    state: "new-inputs-registered",
    cases: [approved.id],
  });
  const witness = head.get(approved.witness.path)?.toString("utf8");
  assert.ok(witness?.includes(`fn ${approved.witness.selector}()`));
  for (const file of [approved.input.path, approved.reference.path])
    assert.ok(witness?.includes(`"${"../../../" + file}"`), file);
});

test("reject any missing or forged pinned source, original input, oracle or Rust witness", () => {
  for (const side of ["base", "head"] as const) {
    for (const path of (side === "base" ? base : head).keys()) {
      for (const bytes of [null, Buffer.from("not the original")]) {
        assert.equal(
          gate(registration, paths, (candidate, key) =>
            candidate === side && key === path ? bytes : read(candidate, key),
          )?.state,
          "invalid-manifest-or-input",
          `${side}:${path}`,
        );
      }
    }
  }
});

test("reject a changed compiler closure or an attempt to rename the case or broaden its scope", () => {
  assert.equal(gate(registration, paths.slice(1))?.state, "invalid-manifest-or-input");
  assert.equal(
    gate(registration, [...paths, "crates/vize_atelier_ssr/src/compile.rs"])?.state,
    "invalid-manifest-or-input",
  );
  for (const field of [
    { id: "compiler/vapor/unrelated" },
    { targets: ["ssr"] },
    { adapter: "arbitrary-rust" },
    { allowOtherSources: true },
  ]) {
    assert.equal(gate([{ ...approved, ...field }])?.state, "invalid-manifest-or-input");
  }
});

test("an old case cannot be reused or edited to satisfy a new admission", () => {
  assert.deepEqual(newVaporHandlerReceiverCases(registration, registration, read, paths), []);
  assert.throws(() => newVaporHandlerReceiverCases(registration, undefined, read, paths));
  assert.throws(() => newVaporHandlerReceiverCases(registration, [], read, paths));
  assert.deepEqual(newVaporHandlerReceiverCases(undefined, undefined, read, paths), []);
});
