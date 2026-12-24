/** Expected-only successors already enforced by the Rust fixture driver. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { Artifact, Diagnostic, TypecheckerCase } from "./typechecker.ts";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const records = [
  [
    "authored-prop-types",
    "cf476bae1ad41e249500ebec4026d91d5be57271f3e15badf25baf9d895418c4",
    "authoredPropTypes",
  ],
  [
    "authored-listener-types",
    "063cd4a2b2e37feeeda22dd071b1357a2083fdf0bf866831ec3f585a3b2460fd",
    "authoredListenerTypes",
  ],
  [
    "tsx-prop-values",
    "81f836ed025c0d28da53e269fa852c71d84f191d0b7f227e9326314304f0533a",
    "tsxPropValues",
  ],
  [
    "template-context-display-names",
    "c0cd30816c37ef47e45872106c1181607ecfdacc935f2327dfc4aa183457abea",
    "templateContextDisplayNames",
  ],
  [
    "component-display-names",
    "489e37c5027e5fc9b31fb43b4506435ccf5fadda4155ab8ead435e6ffe51ae6b",
    "componentDisplayNames",
  ],
  [
    "slots-display-name",
    "484c95e342f7e82834b40865e26d49ada2efe53608412e0d2237e96e4ffc027b",
    "slotsDisplayName",
  ],
  [
    "options-this-display-name",
    "38ea4ea27159a41df7ea23fd955c957fee7b6a02250fc45f0962ebd76b0c2793",
    "optionsThisDisplayName",
  ],
  [
    "with-defaults-display-name",
    "0ddf846ae7b305062a5a39951e621fef1bdcf77955cd6b4895dbf081ba88afc7",
    "withDefaultsDisplayName",
  ],
  [
    "component-member-display",
    "ffd93b341a91d5ce0130a8406defc0d40b7281eec6747d580fc7f29f64085fd2",
    "componentMemberDisplay",
  ],
  [
    "component-input-props-display",
    "881288440a0686925baeaed6627c4a1b8477069e68e3a52b7823e9a9fe8f8c78",
    "componentInputPropsDisplay",
  ],
  [
    "fallthrough-spread-display",
    "1368e3a818c95b429ee3715edfa36cf73722a7abfcc52121c314ff59ebb7eac0",
    "fallthroughSpreadDisplay",
  ],
] as const;
type Record = {
  schema: string;
  qualificationCredit: boolean;
  cases: {
    pack: string;
    case: string;
    frozenPackSha256: string;
    changes: { index: number; before: string; after: string }[];
  }[];
};

function readRecords(root: string) {
  return records.map(([name, digest, schema]) => {
    const reference = {
      path: `tests/_fixtures/tooling/${name}-fix-history/record.json`,
      sha256: digest,
    };
    const raw = fs.readFileSync(path.join(root, reference.path));
    assert.equal(sha256(raw), digest);
    const record = JSON.parse(raw.toString("utf8")) as Record;
    assert.equal(record.schema, `vize.${schema}FixHistory.v1`);
    assert.equal(record.qualificationCredit, false);
    assert.equal(
      new Set(record.cases.map((row) => `${row.pack}/${row.case}`)).size,
      record.cases.length,
    );
    return { reference, record };
  });
}
const admitted = readRecords(repositoryRoot);

const publicSlotRecord = {
  path: "tests/_fixtures/tooling/public-slot-instance-6027-diagnostics.json",
  sha256: "dfb8df77fe2d5a16294a378eefcb1240610ee7d7c12ca12845ad3caf911ecec9",
};

// Match the Rust fixture driver's ordered transition after the display-name edits.
// The slot argument error now reports overload selection, including a new code.
function applyPublicSlots(
  root: string,
  fixture: TypecheckerCase,
  diagnostics: Diagnostic[],
  references: Artifact[],
) {
  const record = JSON.parse(readPinnedArtifact(root, publicSlotRecord).toString("utf8"));
  assert.equal(record.version, 1);
  assert.equal(record.qualificationCredit, false);
  assert.equal(fixture.packReference.sha256, record.frozenPackSha256);
  if (!Object.hasOwn(record.cases, fixture.case)) return;
  const changes: { index: number; before: Diagnostic; after: Diagnostic }[] =
    record.cases[fixture.case];
  for (const { index, before, after } of changes) {
    assert.deepEqual(diagnostics[index], before);
    assert.deepEqual({ ...after, code: before.code, message: before.message }, before);
    diagnostics[index] = after;
  }
  references.push(publicSlotRecord);
}

type CheckerDisplay = {
  schema: string;
  checker: string;
  rows: { cases: string[]; edits: { before: string; after: string; count: number }[] }[];
};
const checkerDisplay = JSON.parse(
  fs.readFileSync(
    path.join(repositoryRoot, "tests/_fixtures/tooling/checker-display-7-1-2.json"),
    "utf8",
  ),
) as CheckerDisplay;
assert.equal(checkerDisplay.schema, "vize.checkerDisplay.v1");

// The workspace checker shortens some type names that the records spell out.
// The Rust fixture driver applies the same edits, after every other successor.
function applyCheckerDisplay(fixture: TypecheckerCase, diagnostics: Diagnostic[]) {
  const name = `${fixture.pack}/${fixture.case}`;
  const row = checkerDisplay.rows.find((row) => row.cases.includes(name));
  for (const { before, after, count } of row?.edits ?? []) {
    let found = 0;
    for (const diagnostic of diagnostics) {
      found += diagnostic.message.split(before).length - 1;
      diagnostic.message = diagnostic.message.replaceAll(before, () => after);
    }
    assert.equal(found, count, `${name}: original occurrences of ${before}`);
  }
}

/** No observed output enters this projection; every other diagnostic field stays exact. */
export function recordedDiagnosticSuccessors(
  fixture: TypecheckerCase,
  authorityRoot = repositoryRoot,
) {
  const diagnostics = structuredClone(fixture.diagnostics);
  // The Rust driver authenticates this one historical pack before comparing
  // its generated ordinals. Only the frozen expected predecessor is projected;
  // captured diagnostics are always compared byte for byte with the successor.
  if (fixture.pack === "required-props-edges") {
    assert.equal(fixture.packReference.path, "required-props-edges/cases.json");
    const historical = JSON.parse(
      readPinnedArtifact(
        path.join(repositoryRoot, "tests/_fixtures/differential/typechecker"),
        fixture.packReference,
      ).toString("utf8"),
    );
    const original = historical.cases.find((row: { id: string }) => row.id === fixture.case);
    assert(original);
    assert.deepEqual(fixture.diagnostics, original.diagnostics);
  }
  const references: Artifact[] = [];
  for (const { reference, record } of authorityRoot === repositoryRoot
    ? admitted
    : readRecords(authorityRoot)) {
    const row = record.cases.find((row) => row.pack === fixture.pack && row.case === fixture.case);
    if (!row) continue;
    assert.equal(fixture.packReference.sha256, row.frozenPackSha256);
    const seen = new Set<number>();
    for (const change of row.changes) {
      assert(Number.isSafeInteger(change.index) && change.index >= 0);
      assert(!seen.has(change.index), "each recorded message changes once per successor");
      seen.add(change.index);
      const diagnostic = diagnostics[change.index];
      assert(diagnostic, "the complete diagnostic roster is retained");
      const predecessor =
        fixture.pack === "required-props-edges"
          ? diagnostic.message.replace(/(_CheckProps_)[0-9]+/gu, "$1#")
          : diagnostic.message;
      assert.equal(predecessor, change.before, `${fixture.id}/${change.index}`);
      diagnostic.message = change.after;
    }
    references.push(reference);
  }
  if (fixture.pack === "public-instance-contract-alignment-6027") {
    applyPublicSlots(authorityRoot, fixture, diagnostics, references);
  }
  applyCheckerDisplay(fixture, diagnostics);
  return { diagnostics, references, qualificationCredit: false as const };
}
