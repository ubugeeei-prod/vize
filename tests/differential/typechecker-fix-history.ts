/** Reuse the exact successors already enforced by the Rust fix-history runner. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { Artifact, Diagnostic, TypecheckerCase } from "./typechecker.ts";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const fixturePrefix = "tests/_fixtures/differential/typechecker/";
const lazyReference = {
  path: "tests/_fixtures/tooling/lazy-constructor-return-fix-history/record.json",
  sha256: "d95b2ffd8753088e4de4613c4f4314c91af58c506f0ef9e6df2834941b7974f3",
};
const publicPropsReference = {
  path: "component-render-h-props-9855/public-props-14332.json",
  sha256: "dc978c842639c7809f52be38d22adde8b7b7b55feec3ecfdd8c48ef0caafe34e",
};
const keyPack = "template-key-expression-typing-4240";
const keyReference = {
  path: `${keyPack}/reserved-component-keys-current.json`,
  sha256: "7f13dcbf3ad2bc8002e2a3af3d61a8fccf969304e83a8910b0868140b2993618",
};
type Frozen = Artifact & { bytes: number; body: string };
type HistoricalCase = {
  id: string;
  inputs: { file: string; source: string }[];
  diagnostics: Diagnostic[];
};
type Pack = { sourceRevision: string; cases: HistoricalCase[] };
type LazyRecord = {
  schema: string;
  sourceIssue: number;
  qualificationCredit: boolean;
  sourceProducerSha256: string;
  cases: {
    pack: string;
    case: string;
    frozenPack: Frozen;
    inputs: Frozen[];
    previousDiagnostics: Diagnostic[];
    currentDiagnostics: Diagnostic[];
    changes: { index: number; before: string; after: string }[];
  }[];
};
export type FixHistoryDiagnosticAuthority = {
  kind: "finite-fix-history";
  sourceIssue: 14226 | 14325;
  referenceRoot: "repository" | "typechecker-fixtures";
  reference: Artifact;
  predecessor?: Artifact;
  qualificationCredit: false;
};

export function selectFixHistoryAuthorities(
  root: string,
  fixtures: TypecheckerCase[],
  authorityRoot = repositoryRoot,
): TypecheckerCase[] {
  // The authority belongs to this tool's repository. A caller can supply a
  // copied fixture root without supplying or recapturing a diagnostic oracle.
  const record: LazyRecord = JSON.parse(
    readPinnedArtifact(authorityRoot, lazyReference).toString("utf8"),
  );
  assert.equal(record.schema, "vize.lazyConstructorReturnFixHistory.v1");
  assert.equal(record.sourceIssue, 14325);
  assert.equal(record.qualificationCredit, false);
  assert.equal(record.cases.length, 7);
  readPinnedArtifact(authorityRoot, {
    path: "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs",
    sha256: record.sourceProducerSha256,
  });
  const packs = new Set([...record.cases.map((row) => row.pack), keyPack]);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const authored: TypecheckerCase[] = manifest.cases.filter((row: TypecheckerCase) =>
    packs.has(row.pack),
  );
  assert.equal(
    sha256(Buffer.from(JSON.stringify(authored))),
    "1be158d02fb408eaa5600d7898a1094a4651f9f8dbe5ce987b5e3b45b3b62a08",
    "all original affected manifest entries stay frozen",
  );
  assert.deepEqual(
    fixtures
      .filter((row) => packs.has(row.pack))
      .map(({ diagnostics: _diagnostics, ...row }) => row),
    authored,
    "selection retains every original case and its execution context",
  );
  const selected = new Map<
    string,
    { diagnostics: Diagnostic[]; authority: FixHistoryDiagnosticAuthority }
  >();
  for (const row of record.cases) {
    for (const frozen of [row.frozenPack, ...row.inputs]) {
      assert(frozen.path.startsWith(fixturePrefix));
      const bytes = readPinnedArtifact(root, {
        path: frozen.path.slice(fixturePrefix.length),
        sha256: frozen.sha256,
      });
      assert.equal(bytes.length, frozen.bytes);
      assert.deepEqual(bytes, Buffer.from(frozen.body));
    }
    const pack: Pack = JSON.parse(row.frozenPack.body);
    const original = pack.cases.find((item) => item.id === row.case);
    const fixture = fixtures.find((item) => item.pack === row.pack && item.case === row.case);
    assert(original && fixture);
    assert.deepEqual(fixture.packReference, {
      path: row.frozenPack.path.slice(fixturePrefix.length),
      sha256: row.frozenPack.sha256,
    });
    assert.deepEqual(fixture.diagnostics, original.diagnostics);
    assert.deepEqual(
      fixture.inputs.map(({ file, path: inputPath, sha256: digest }) => ({
        file,
        path: inputPath,
        sha256: digest,
      })),
      original.inputs.map((input) => ({
        file: input.file,
        path: `${row.pack}/${input.source}`,
        sha256: row.inputs.find(
          (item) => item.path === `${fixturePrefix}${row.pack}/${input.source}`,
        )!.sha256,
      })),
    );
    let previous = original.diagnostics;
    const predecessor =
      row.pack === "component-render-h-props-9855" ? publicPropsReference : undefined;
    if (predecessor) {
      const publicProps: Pack = JSON.parse(readPinnedArtifact(root, predecessor).toString("utf8"));
      assert.equal(publicProps.sourceRevision, "e3562683a2a13c1dcaa8103d670e9023f6fc2249");
      assert.equal(publicProps.cases.length, 1);
      assert.deepEqual({ ...publicProps.cases[0], diagnostics: original.diagnostics }, original);
      previous = publicProps.cases[0].diagnostics;
    }
    assert.deepEqual(row.previousDiagnostics, previous);
    const expected = structuredClone(previous);
    assert.equal(row.changes.length, 1);
    for (const change of row.changes) {
      assert.equal(expected[change.index].message, change.before);
      expected[change.index].message = change.after;
    }
    assert.deepEqual(
      expected,
      row.currentDiagnostics,
      "only the seven approved display changes apply",
    );
    assert(!selected.has(fixture.id));
    selected.set(fixture.id, {
      diagnostics: row.currentDiagnostics,
      authority: {
        kind: "finite-fix-history",
        sourceIssue: 14325,
        referenceRoot: "repository",
        reference: { ...lazyReference },
        ...(predecessor ? { predecessor: { ...predecessor } } : {}),
        qualificationCredit: false,
      },
    });
  }
  const keyFixture = fixtures.find(
    (row) => row.pack === keyPack && row.case === "component-keys-outside-props-and-events",
  );
  assert(keyFixture);
  assert.deepEqual(keyFixture.packReference, {
    path: `${keyPack}/cases.json`,
    sha256: "8c6745493fdb11f97e30ac0b28475f345e417c2b3ccf0d4dcb4b9d650482670f",
  });
  readPinnedArtifact(root, keyFixture.packReference);
  assert.deepEqual(keyFixture.diagnostics, []);
  assert.deepEqual(
    keyFixture.inputs.map((input) => [input.path, input.sha256]),
    [
      [
        `${keyPack}/tsconfig.json.txt`,
        "1c527226a15d6c5b6204ece1efc333308251f5e6c21680b355aaaf811d333047",
      ],
      [
        `${keyPack}/Child.vue.txt`,
        "7f73cdcd4f43192d8a5272891ae3d8c545c7248e9d72c09ebc05815ce53cd9d0",
      ],
      [
        `${keyPack}/Component.vue.txt`,
        "f57a7c628ec96f48dd16b4052aac6d97323921906123afd5dd24be587c9de066",
      ],
    ],
  );
  for (const input of keyFixture.inputs) readPinnedArtifact(root, input);
  const keyDiagnostics: Diagnostic[] = JSON.parse(
    readPinnedArtifact(root, keyReference).toString("utf8"),
  );
  assert.equal(keyDiagnostics.length, 2);
  selected.set(keyFixture.id, {
    diagnostics: keyDiagnostics,
    authority: {
      kind: "finite-fix-history",
      sourceIssue: 14226,
      referenceRoot: "typechecker-fixtures",
      reference: { ...keyReference },
      qualificationCredit: false,
    },
  });
  assert.equal(selected.size, 8);
  return fixtures.map((fixture) => {
    const current = selected.get(fixture.id);
    return current
      ? { ...fixture, diagnostics: current.diagnostics, diagnosticAuthority: current.authority }
      : fixture;
  });
}
