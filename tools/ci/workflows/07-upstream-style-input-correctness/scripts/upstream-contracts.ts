import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import {
  bindings,
  canonical,
  comparisons,
  policies,
  unitAlias,
  version,
  type Fixture,
  type Style,
} from "./upstream-fixtures.ts";
import { json, object, parse, string, type Json } from "./literal-style-io.ts";

function span(source: string, token: string, from = 0): readonly [number, number] {
  const bytes = Buffer.from(source);
  const at = bytes.indexOf(Buffer.from(token), from);
  assert(at >= 0, `frozen marker ${token}`);
  return [at, at + Buffer.byteLength(token)];
}
export function located(
  fixture: Fixture,
): { style: Style; block: readonly [number, number]; fact: Json }[] {
  const output = [];
  let from = 0;
  for (const style of fixture.styles) {
    const open = span(fixture.source, style.open, from);
    const start = open[1];
    const end = start + Buffer.byteLength(style.body);
    assert.equal(Buffer.from(fixture.source).subarray(start, end).toString("utf8"), style.body);
    assert.equal(
      Buffer.from(fixture.source)
        .subarray(end, end + 8)
        .toString("utf8"),
      "</style>",
    );
    from = end + 8;
    const language = {
      scss: "Scss",
      sass: "Sass",
      less: "Less",
      stylus: "Stylus",
      css: "Css",
      opaque: "Opaque",
    }[style.lang];
    const attrs = style.attrs.map((attr) => {
      const bounds = span(fixture.source, attr.token, open[0]);
      assert(bounds[1] <= open[1], "frozen attribute belongs to its opening tag");
      return { name: attr.name, value: attr.value, span: bounds };
    });
    output.push({
      style,
      block: [start, end] as const,
      fact: json({
        body: style.body,
        block: [start, end],
        language,
        upstreamLanguage: style.lang,
        containerIndex: style.containerIndex,
        styleIndex: style.styleIndex,
        firstLine:
          Buffer.from(fixture.source)
            .subarray(0, start)
            .filter((byte) => byte === 10).length + 1,
        attrs,
        rootIdentity: true,
        sliceIdentity: true,
        versionMatches: true,
      }),
    });
  }
  return output;
}
const facts = (fixture: Fixture): Json[] =>
  located(fixture)
    .filter((row) => row.style.lang !== "css" && row.style.lang !== "opaque")
    .map((row) => row.fact);
export function unitExpected(): Readonly<Record<string, Json>> {
  const output: Record<string, Json> = {};
  for (const fixture of canonical)
    output[`unit-${fixture.id}`] = {
      schema: "vize-upstream-unit-v1",
      kind: "canonical",
      id: `unit-${fixture.id}`,
      source: fixture.source,
      facts: facts(fixture),
    };
  output["unit-alias-layout"] = {
    schema: "vize-upstream-unit-v1",
    kind: "alias-layout",
    id: "unit-alias-layout",
    source: unitAlias.source,
    facts: facts(unitAlias),
    cssSkipped: true,
    observedStylusComplete: false,
  };
  output["unit-versions"] = {
    schema: "vize-upstream-unit-v1",
    kind: "versions",
    id: "unit-versions",
    source: version.source,
    facts: facts(version),
    same: { Ok: ".card { width: 2px; }" },
    sibling: { Err: "StyleSelection" },
    foreign: [version.source, version.source.replaceAll("$gap", "$pad")].map((source) => ({
      source,
      result: { Err: "SourceVersion" },
      version: { Err: "SourceVersion" },
    })),
  };
  const calls = [
    {
      call: span(bindings.source, "v-bind( 'size.w' )"),
      argument: span(bindings.source, "size.w"),
      expression: "size.w",
    },
  ];
  output["unit-bindings"] = json({
    schema: "vize-upstream-unit-v1",
    kind: "bindings",
    id: "unit-bindings",
    source: bindings.source,
    facts: facts(bindings),
    calls,
    legacyCalls: calls,
  });
  assert.equal(Object.keys(output).length, 19);
  return output;
}
function cliExpected(fixture: Fixture, directory: string): Json {
  const policy = fixture.id.startsWith("policy-");
  const file = join(directory, policy ? fixture.id.slice("policy-".length) + ".vue" : "雪😀.vue");
  const selected = located(fixture).filter(
    (row) =>
      row.style.lang !== "css" &&
      row.style.lang !== "opaque" &&
      !row.style.attrs.some((attr) => attr.name === "src"),
  );
  const jobs = selected.map((row) => ({ file, lang: row.style.lang, source: row.style.body }));
  const pending = selected.map((row) => ({
    file,
    absolute: file,
    index: row.style.styleIndex,
    lang: row.style.lang,
    source: row.style.body,
    firstLine: object(row.fact, "frozen fact").firstLine,
  }));
  const common = {
    schema: "vize-upstream-cli-v1",
    kind: policy ? "policy" : "comparison",
    id: `cli-${fixture.id}`,
    source: fixture.source,
    temporaryDirectory: directory,
    file,
    absolute: file,
    referenceJobs: jobs,
    referencePending: pending,
  };
  if (!policy)
    return json({
      ...common,
      nativeJobs: jobs,
      nativePending: pending,
      facts: selected.map((row) => row.fact),
    });
  if (fixture.id === "policy-opaque") {
    const rows = located(fixture);
    const opaque = rows.at(0);
    const input = rows.at(1);
    assert(opaque !== undefined && input !== undefined);
    return json({
      ...common,
      native: {
        kind: "per-style",
        outcomes: [
          {
            kind: "language-refusal",
            rawLanguage: "opaque",
            result: { Err: "Language" },
            block: opaque.block,
          },
          { kind: "input", fact: input.fact },
        ],
      },
    });
  }
  const issue =
    fixture.id === "policy-external"
      ? { code: "ExternalSource", token: "src='./external.scss'" }
      : { code: "DuplicateAttribute", token: "lang='scss'" };
  return json({
    ...common,
    native: {
      kind: "descriptor-refusal",
      issues: [{ code: issue.code, containerIndex: 1, span: span(fixture.source, issue.token) }],
      errors: [],
    },
  });
}
export function referenceContract(): Json {
  const cli: Record<string, Json> = {};
  for (const fixture of [...comparisons, ...policies])
    cli[`cli-${fixture.id}`] = cliExpected(
      fixture,
      `/__VIZE_UPSTREAM_FIXTURE_TEMP__/${fixture.id}`,
    );
  return {
    schema: "vize-upstream-input-reference-v1",
    unit: unitExpected(),
    cli,
    scope: "original-request-custody-only",
    providerExecuted: false,
    sourceMapAssociationQualified: false,
  };
}
export function syntheticRecords(temporaryRoot: string): Readonly<Record<string, Json>> {
  const records: Record<string, Json> = { ...unitExpected() };
  for (const fixture of [...comparisons, ...policies])
    records[`cli-${fixture.id}`] = cliExpected(fixture, join(temporaryRoot, fixture.id));
  return records;
}
export function compareRecords(
  records: Readonly<Record<string, unknown>>,
  temporaryRoot: string,
): void {
  const expectedUnit = unitExpected();
  const expectedNames = [
    ...Object.keys(expectedUnit),
    ...[...comparisons, ...policies].map((fixture) => `cli-${fixture.id}`),
  ].sort();
  assert.deepEqual(Object.keys(records).sort(), expectedNames);
  for (const [id, expected] of Object.entries(expectedUnit))
    assert.deepEqual(json(records[id]), expected, `complete ${id}`);
  for (const fixture of [...comparisons, ...policies]) {
    const id = `cli-${fixture.id}`;
    const packet = object(records[id], `complete ${id}`);
    const directory = string(packet.temporaryDirectory, "actual temporary SFC directory");
    assert(isAbsolute(directory));
    const inside = relative(temporaryRoot, directory);
    assert(
      inside !== "" && !inside.startsWith("..") && !isAbsolute(inside),
      "owned temporary fixture directory",
    );
    assert.deepEqual(json(packet), cliExpected(fixture, directory), `complete ${id}`);
  }
}
export function validateDirectory(directory: string, temporaryRoot: string): Json {
  const actualFiles = readdirSync(directory).sort();
  const ids = Object.keys(syntheticRecords(temporaryRoot)).sort();
  assert.deepEqual(actualFiles, ids.flatMap((id) => [`${id}.json`, `${id}.source.vue`]).sort());
  const records: Record<string, unknown> = {};
  for (const id of ids) {
    const packet = parse(readFileSync(join(directory, `${id}.json`)));
    const source = string(object(packet, id).source, `${id} complete source`);
    assert.deepEqual(
      readFileSync(join(directory, `${id}.source.vue`)),
      Buffer.from(source),
      `${id} raw source bytes`,
    );
    records[id] = packet;
  }
  compareRecords(records, temporaryRoot);
  return {
    schema: "vize-upstream-input-comparison-v1",
    packets: 41,
    rawSourceCopies: 41,
    unitPackets: 19,
    cliPackets: 22,
    physicalTemporarySfcCases: 22,
    canonicalCasesPerPath: 16,
    fullCliComparisonCases: 19,
    completeSerializedJobRowsCompared: 22,
    legacyPolicyJobRows: 3,
    bindingLawCaptured: true,
    foreignAndStaleRejected: true,
    sourceBytesAttributesOrderAndVersionsCompared: true,
    providerExecuted: false,
    sourceMapAssociationQualified: false,
  };
}
