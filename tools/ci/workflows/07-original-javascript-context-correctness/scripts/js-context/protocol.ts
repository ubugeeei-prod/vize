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
      head: "3b551e342945928d30eefa600089b880e593c1d1",
      tree: "14e95781669b5b647f26ce83f1b1fe351657b329",
    },
    "Frozen source identity",
  );
  const original = record(readJson(join(here, "source-review.json.txt")), "source review");
  invariant(
    sha(readFileSync(join(here, "source-review.json.txt"))) === row.sourceReceiptSha256,
    "Owning review hash",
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
