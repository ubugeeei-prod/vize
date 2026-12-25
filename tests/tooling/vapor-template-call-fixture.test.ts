import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import {
  newVaporTemplateCallCases,
  VAPOR_TEMPLATE_CALL_CASE,
} from "../../.x/support/compat/github/vapor-template-call-fixture.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const approved = [VAPOR_TEMPLATE_CALL_CASE];
const sources = VAPOR_TEMPLATE_CALL_CASE.sources.map((source) => source.path);
// Admitted producers that changed later; their admitted bytes are frozen under
// the byte-custody fixtures.
const frozenProducers = new Set([
  "crates/vize_atelier_vapor/src/generate/expression.rs",
  "crates/vize_atelier_vapor/src/generate/expression_retained.rs",
  "crates/vize_atelier_vapor/src/generate/operations/events.rs",
]);
function read(side: "base" | "head", filename: string): Buffer | null {
  const source = VAPOR_TEMPLATE_CALL_CASE.sources.find((source) => source.path === filename);
  const admitted = frozenProducers.has(filename)
    ? `tests/_fixtures/byte-custody/${filename}`
    : filename;
  const file = side === "base" ? source?.beforeFixture : admitted;
  if (!file) return null;
  try {
    return fs.readFileSync(recordedSource(file));
  } catch {
    return null;
  }
}

test("the original thirteen-position packet book admits only its exact source closure", () => {
  assert.deepEqual(newVaporTemplateCallCases(undefined, approved, read, sources), [
    VAPOR_TEMPLATE_CALL_CASE.id,
  ]);
  assert.deepEqual(newVaporTemplateCallCases(undefined, undefined, read, sources), []);
  assert.throws(
    () =>
      newVaporTemplateCallCases(undefined, approved, read, [
        ...sources,
        "crates/vize_atelier_vapor/src/other.rs",
      ]),
    /source closure/u,
  );
  assert.throws(
    () => newVaporTemplateCallCases(undefined, approved, read, sources.slice(1)),
    /source closure/u,
  );
  assert.throws(
    () => newVaporTemplateCallCases(undefined, [...approved, ...approved], read, sources),
    /one closed/u,
  );
});

test("source, old public packets, original inputs, witness and runtime lock cannot be substituted", () => {
  for (const [side, filename] of [
    ["base", sources[0]!],
    ["head", sources[0]!],
    ["head", VAPOR_TEMPLATE_CALL_CASE.sources[0].beforeFixture],
    ...[
      VAPOR_TEMPLATE_CALL_CASE.input,
      VAPOR_TEMPLATE_CALL_CASE.reference,
      VAPOR_TEMPLATE_CALL_CASE.predecessor,
      VAPOR_TEMPLATE_CALL_CASE.reporter,
      VAPOR_TEMPLATE_CALL_CASE.runtime,
      VAPOR_TEMPLATE_CALL_CASE.witness,
    ].map((file) => ["head", file.path]),
  ]) {
    const changed = (current: "base" | "head", file: string) => {
      const bytes = read(current, file);
      return current === side && file === filename && bytes
        ? Buffer.concat([bytes, Buffer.from("\n")])
        : bytes;
    };
    assert.throws(
      () => newVaporTemplateCallCases(undefined, approved, changed, sources),
      /missing\/stale/u,
    );
  }
});

test("the historical row is immutable and cannot confer fresh credit", () => {
  assert.deepEqual(
    newVaporTemplateCallCases(
      approved,
      approved,
      () => {
        throw new Error("historical rows are not a new receipt");
      },
      sources,
    ),
    [],
  );
  assert.throws(() => newVaporTemplateCallCases(approved, [], read, sources), /immutable/u);
});
