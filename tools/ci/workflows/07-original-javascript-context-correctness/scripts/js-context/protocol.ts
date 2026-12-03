import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { array, equal, invariant, natural, readJson, record, sha, text } from "./values.ts";
export const here = dirname(fileURLToPath(import.meta.url));
export interface RuntimeName {
  crate: string;
  name: string;
  file: string;
}
export interface CompileCase {
  id: string;
  owningFile: string;
  documentationLine: number;
  documentationTag: string;
  negative: string;
  negativeSha256: string;
  positive: string;
  positiveSha256: string;
  positiveStdout: string;
  expectedCode: string | null;
  expectedMessage: string | null;
  target: string;
}
export function plan(value?: unknown) {
  const row = record(value ?? readJson(join(here, "protocol.json")), "protocol");
  invariant(
    row.schema === "vize.original-javascript-context-qualification.v1" &&
      typeof row.reviewed === "boolean",
    "Protocol schema/admission",
  );
  equal(
    row.counts,
    {
      runtime: 27,
      negative: 7,
      positive: 7,
      qualifiedLinuxBudgetControls: 3,
      driverControls: 15,
      positiveExecutions: 7,
    },
    "Exact frozen witness partitions",
  );
  const source = record(row.source, "source");
  equal(
    source,
    {
      head: "6dc3813cb5555d05734e9f2548983d6aaae03d12",
      tree: "eea42d159366b24c3565acf7b97e64a898712c8a",
    },
    "Frozen source identity",
  );
  const original = record(readJson(join(here, "source-review.json.txt")), "source review");
  invariant(
    sha(readFileSync(join(here, "source-review.json.txt"))) === row.sourceReceiptSha256,
    "Owning review hash",
  );
  const successor = record(readJson(join(here, "source-successor.json.txt")), "source successor");
  invariant(
    sha(readFileSync(join(here, "source-successor.json.txt"))) === row.sourceSuccessorSha256,
    "Separate successor authority hash",
  );
  equal(
    [successor.schema, successor.base, successor.baseTree, successor.source],
    [
      "vize.l1-surface-case-alias-source-review.v1",
      original.source,
      original.tree,
      {
        head: "10b0dfa004174f10822d20a431b3a14586d77d6d",
        tree: "ea85b065748f2d8a88056a819b4ee2f644f73ec9",
      },
    ],
    "Exact source-only successor of the preserved historical review",
  );
  equal(successor.sourcePaths13Unchanged, original.paths, "All thirteen source leaves preserved");
  equal(row.locks, original.locks, "All four historical lock identities preserved");
  equal(
    [successor.localCompile, successor.localCargo, successor.actions, successor.pushed],
    [false, false, false, false],
    "Successor source receipt grants no compiled or campaign credit",
  );
  const suffix = record(
    readJson(join(here, "source-suffix-successor.json.txt")),
    "safe prefix successor",
  );
  invariant(
    sha(readFileSync(join(here, "source-suffix-successor.json.txt"))) ===
      row.sourceSuffixSuccessorSha256,
    "Separate safe-prefix successor authority hash",
  );
  equal(
    [suffix.schema, suffix.base, suffix.baseTree, suffix.source],
    [
      "vize.l1-directive-prefix-source-review.v1",
      record(successor.source, "alias source").head,
      record(successor.source, "alias source").tree,
      {
        head: "e873bbc8004392018d10dc516070e30bbc780ada",
        tree: "7e90ca4befa47f6ed857078fe727a6b51bcfe29f",
      },
    ],
    "Exact safe-prefix child of unchanged alias source",
  );
  equal(
    [suffix.file, suffix.before, suffix.after],
    [
      "davinci/vize_l1/tests/vue_directive_syntax.rs",
      "    assert_eq!(shape.name.slice(&raw), &raw[2..]);\n",
      '    assert_eq!(\n        shape.name.slice(&raw),\n        raw.strip_prefix("v-")\n' +
        '            .expect("fixture has the full directive prefix")\n    );\n',
    ],
    "Only a checked exact fixture prefix replaces the unsafe UTF8 suffix",
  );
  equal(
    [suffix.localCompile, suffix.localCargo, suffix.actions, suffix.pushed],
    [false, false, false, false],
    "Safe-prefix receipt grants no compiled or campaign credit",
  );
  const conventions = record(
    readJson(join(here, "source-form-feed-successor.json.txt")),
    "form-feed conventions source",
  );
  invariant(
    sha(readFileSync(join(here, "source-form-feed-successor.json.txt"))) ===
      row.sourceFormFeedSuccessorSha256,
    "Separate form-feed source authority hash",
  );
  equal(
    [conventions.schema, conventions.base, conventions.baseTree, conventions.source],
    [
      "vize.form-feed-test-conventions-source-review.v1",
      record(suffix.source, "prefix source").head,
      record(suffix.source, "prefix source").tree,
      source,
    ],
    "Exact form-feed conventions child of unchanged prefix source",
  );
  equal(
    [conventions.file, conventions.primaryClippyFixes, conventions.helperPolicy],
    [
      "davinci/vize_l1/tests/sfc_form_feed.rs",
      { stdStringTypes: 4, resultUnwraps: 2, stdFormatMacros: 3 },
      {
        returnType: "Result<Vec<Block>, &'static str>",
        splitErrorCodePreserved: true,
        utf8ErrorPreservedAsExplicitStaticError: true,
        noHelperPanicExpectOrUnwrap: true,
        allUnexpectedErrorsReachTestBoundary: true,
      },
    ],
    "Only owning strings and honest fallible fixture helper",
  );
  equal(
    [
      conventions.localRustCompilation,
      conventions.localCargo,
      conventions.actions,
      conventions.pushed,
    ],
    [false, false, false, false],
    "Form-feed receipt grants no compiled or campaign credit",
  );
  equal(
    row.sourcePaths,
    [
      ...array(original.paths, "historical source paths"),
      { file: successor.file, sha256: successor.afterSha256, lines: 500 },
      { file: suffix.file, sha256: suffix.afterSha256, lines: 343 },
      { file: conventions.file, sha256: conventions.afterSha256, lines: 130 },
    ],
    "Historical leaves plus all three current baseline fixtures",
  );
  equal(
    suffix.sourcePaths14Unchanged,
    array(row.sourcePaths, "source paths").slice(0, 14),
    "All original source leaves and alias fixture remain byte-identical",
  );
  equal(suffix.locks, row.locks, "All four locks remain byte-identical through safe prefix child");
  equal(
    conventions.originalSourcePaths15Unchanged,
    array(row.sourcePaths, "source paths").slice(0, 15),
    "All original source leaves and previous two fixtures remain byte-identical",
  );
  equal(
    array(conventions.locks, "form-feed locks").map((value) => {
      const lock = record(value, "lock");
      return { file: lock.file, sha256: lock.sha256 };
    }),
    array(row.locks, "protocol locks").map((value) => {
      const lock = record(value, "lock");
      return { file: lock.file, sha256: lock.sha256 };
    }),
    "All four exact lock byte identities remain unchanged",
  );
  equal(
    [successor.file, successor.before, successor.after],
    [
      "davinci/vize_l1/tests/surface_fidelity.rs",
      "    let cases: [(&str, &str, &[&str], &str, &[&str]); 4] = [\n",
      "    type StructureCase<'a> = (&'a str, &'a str, &'a [&'a str], &'a str, &'a [&'a str]);\n" +
        "    let cases: [StructureCase<'_>; 4] = [\n",
    ],
    "Only the local five-field alias transports the same four rows",
  );
  const inverse = record(row.inverse, "current inverse"),
    fullInverse = record(conventions.fullInverse, "form-feed inverse");
  equal(
    [inverse.target, inverse.tree, inverse.argv, inverse.sha256],
    [fullInverse.target, fullInverse.tree, fullInverse.argv, fullInverse.sha256],
    "Current canonical inverse is separately bound to the successor",
  );
  equal(row.runtimeNames, original.requiredRuntimeNames, "All exact owning runtime names");
  equal(row.runtimeCounts, original.requiredRuntimeCounts, "Owning runtime partition");
  const runtimeNames: RuntimeName[] = array(row.runtimeNames, "runtime names").map((value) => {
    const entry = record(value, "runtime name");
    return {
      crate: text(entry.crate, "crate"),
      name: text(entry.name, "name"),
      file: text(entry.file, "file"),
    };
  });
  invariant(
    runtimeNames.length === 27 && new Set(runtimeNames.map((item) => item.name)).size === 27,
    "Exact27 unique runtime names",
  );
  const cases: CompileCase[] = array(row.compileCases, "compile cases").map((value) => {
    const entry = record(value, "compile case");
    const result = {
      id: text(entry.id, "id"),
      owningFile: text(entry.owningFile, "owningFile"),
      documentationLine: natural(entry.documentationLine, "documentation line"),
      documentationTag: text(entry.documentationTag, "doc tag"),
      negative: text(entry.negative, "negative"),
      negativeSha256: text(entry.negativeSha256, "negative hash"),
      positive: text(entry.positive, "positive"),
      positiveSha256: text(entry.positiveSha256, "positive hash"),
      positiveStdout: text(entry.positiveStdout, "positive stdout"),
      expectedCode: entry.expectedCode === null ? null : text(entry.expectedCode, "expected code"),
      expectedMessage:
        entry.expectedMessage === null ? null : text(entry.expectedMessage, "message"),
      target: text(entry.target, "target"),
    };
    invariant(/^[a-z_]+$/.test(result.id), "Fixture identity");
    equal(
      result.positiveStdout,
      `original-js-positive:${result.id}:linked-owner-ok\n`,
      "Declared linked owner execution witness",
    );
    for (const kind of ["negative", "positive"] as const) {
      invariant(result[kind] === `fixtures/${result.id}.${kind}.rs`, "Fixture path");
      invariant(
        sha(readFileSync(join(here, result[kind]))) ===
          (kind === "positive" ? result.positiveSha256 : result.negativeSha256),
        "Fixture exact bytes",
      );
    }
    invariant(
      result.expectedCode === null
        ? result.id === "declarations_lifetime" &&
            result.expectedMessage === "lifetime may not live long enough"
        : /^E\d{4}$/.test(result.expectedCode) && result.expectedMessage === null,
      "Specific target rejection",
    );
    return result;
  });
  invariant(
    cases.length === 7 && new Set(cases.map((item) => item.id)).size === 7,
    "Exact7 paired consumers",
  );
  equal(
    cases.map((item) => item.id),
    [
      "declarations_private",
      "declarations_owner_drop",
      "declarations_lifetime",
      "file_context_private",
      "file_context_lifetime",
      "parser_setup_private",
      "parser_setup_lifetime",
    ],
    "Specific7 cases",
  );
  equal(
    cases.map((item) => item.expectedCode),
    ["E0451", "E0505", null, "E0451", "E0515", "E0451", "E0515"],
    "Exact seven ownership rejection causes",
  );
  const donor = record(row.donor, "donor");
  equal(
    [donor.head, donor.tree],
    ["8a15781296b725703de6f5c0931f89635aa9f62e", "6461b77f0e0580fccf5af4be3a463e96b3019028"],
    "Exact qualified donor closure",
  );
  equal(
    Object.keys(record(donor.files, "donor files")).sort(),
    [
      "runner.ts",
      "budget.ts",
      "budget.test.ts",
      "budget-fixture.ts",
      "evidence.ts",
      "evidence.test.ts",
      "fixtures.ts",
      "observer.rs",
      "protocol.json",
    ].sort(),
    "All9 unchanged qualified helper inputs",
  );
  return {
    raw: row,
    source: { head: text(source.head, "head"), tree: text(source.tree, "tree") },
    runtimeNames,
    cases,
    donor: record(row.donor, "donor"),
    reviewed: row.reviewed,
  };
}
export function verifyDocumentation(source: string, cases: readonly CompileCase[]): void {
  for (const item of cases) {
    const lines = readFileSync(join(source, item.owningFile), "utf8").split("\n");
    const opening = item.documentationLine - 2;
    invariant(
      lines[opening] === "/// ```" + item.documentationTag,
      "Exact documented case opening",
    );
    const body: string[] = [];
    let index = opening + 1;
    for (; index < lines.length && lines[index] !== "/// ```"; index++) {
      const line = lines[index];
      invariant(line !== undefined && line.startsWith("///"), "Unterminated documented case");
      body.push(line.replace(/^\/\/\/ ?/, ""));
    }
    invariant(lines[index] === "/// ```", "Exact closing fence");
    equal(
      body.join("\n") + "\n",
      readFileSync(join(here, item.negative), "utf8"),
      "Compiler negative is exact documented source",
    );
  }
}

export function requireReviewed(value: boolean): void {
  invariant(value, "Unreviewed protocol: no provider/build/runtime admission");
}
