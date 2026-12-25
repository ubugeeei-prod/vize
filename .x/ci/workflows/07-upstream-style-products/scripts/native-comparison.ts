import assert from "node:assert/strict";
import { join } from "node:path";
import {
  array,
  integer,
  json,
  keys,
  object,
  parse,
  string,
  type Json,
} from "./literal-style-io.ts";
import { project } from "./protocol.ts";
import { diagnosticFromAst, expectedAssociation } from "./reference-contract.ts";
import type { Case } from "./inputs.ts";
function bytes(value: unknown): Buffer {
  return Buffer.from(
    array(value, "complete raw stream bytes").map((value) => {
      const byte = integer(value, "raw byte");
      assert(byte <= 255);
      return byte;
    }),
  );
}
export function assertStderrBytes(actual: Buffer, expected: string): void {
  assert.deepEqual(actual, Buffer.from(expected, "utf8"), "complete stderr byte parity");
}
export function expectedInput(row: Case): Json {
  const source = Buffer.from(row.source);
  const opening = `<style lang='${row.rawLanguage}' scoped module='theme'>`;
  const open = source.indexOf(Buffer.from(opening));
  assert(open >= 0);
  const start = open + Buffer.byteLength(opening);
  const end = start + Buffer.byteLength(row.body);
  assert.deepEqual(source.subarray(start, end), Buffer.from(row.body));
  assert.equal(source.subarray(end, end + 8).toString("utf8"), "</style>");
  const attrs = [
    ["lang", row.rawLanguage, `lang='${row.rawLanguage}'`],
    // The owning open-boundary scanner consumes ASCII whitespace before it
    // decides that an attribute has no '='. Preserve that original geometry.
    ["scoped", null, "scoped "],
    ["module", "theme", "module='theme'"],
  ].map(([name, value, token]) => {
    assert(name !== undefined && token !== undefined && token !== null);
    const at = source.indexOf(Buffer.from(token), open);
    assert(at >= open && at + Buffer.byteLength(token) <= start);
    return { name, value, span: [at, at + Buffer.byteLength(token)] };
  });
  return json({
    body: row.body,
    language: row.language,
    rawLanguage: row.rawLanguage,
    containerIndex: 1,
    styleIndex: 0,
    firstLine: 3,
    block: [start, end],
    attrs,
    rootIdentity: true,
    sliceIdentity: true,
    versionMatches: true,
  });
}
function expectedError(value: unknown): Json {
  const ref = object(value, "whole independent native error");
  const fields: Record<string, Json> = {};
  for (const [name, native] of Object.entries(
    object(ref.publicNativeFields, "all native public fields"),
  ))
    fields[name] = name === "span" ? json(native) : diagnosticFromAst(native);
  return json({ text: ref.text, message: ref.message, name: ref.name, stack: ref.stack, fields });
}
export function compareNative(
  value: unknown,
  input: readonly Case[],
  references: readonly Json[],
  providers: readonly Json[],
): Json {
  const packet = keys(
    value,
    ["schema", "expectedRows", "complete", "rows", "error"],
    "complete produced capture",
  );
  assert.equal(packet.schema, "vize-upstream-produced-capture-v1");
  assert.equal(packet.expectedRows, 36);
  assert.equal(packet.complete, true);
  assert.equal(packet.error, null);
  const rows = array(packet.rows, "all original upstream attempts");
  assert.equal(rows.length, 36);
  assert.equal(references.length, 36);
  assert.equal(providers.length, 36);
  let compiled = 0;
  let errors = 0;
  let maps = 0;
  let sources = 0;
  for (const [index, expected] of input.entries()) {
    const actual = keys(
      rows[index],
      ["id", "expected", "file", "source", "input", "process", "outcome"],
      "whole native row",
    );
    const reference = object(references[index], "whole actual independent row");
    const provider = object(providers[index], "actual registry provider identity");
    assert.equal(actual.id, expected.id);
    assert.equal(actual.expected, expected.expected);
    const file = join(project, expected.id, expected.fileName);
    assert.equal(actual.file, file);
    assert.equal(actual.source, expected.source);
    assert.deepEqual(actual.input, expectedInput(expected));
    const process = keys(
      actual.process,
      [
        "status",
        "stdout",
        "stderr",
        "response",
        "stdoutBytes",
        "stderrBytes",
        "responseBytes",
        "timedOut",
        "groupDrained",
        "forcedCleanup",
        "rawComplete",
      ],
      "full owned process outcome",
    );
    assert.deepEqual(process.status, { code: 0, success: true, display: "exit status: 0" });
    assert.equal(process.timedOut, false);
    assert.equal(process.groupDrained, true);
    assert.equal(process.forcedCleanup, false);
    assert.equal(process.rawComplete, true);
    const out = bytes(process.stdout);
    const err = bytes(process.stderr);
    const response = bytes(process.response);
    assert.equal(process.stdoutBytes, out.length);
    assert.equal(process.stderrBytes, err.length);
    assert.equal(process.responseBytes, response.length);
    assert.equal(out.length, 0, "all frozen provider attempts have empty stdout");
    const wire = keys(
      parse(response),
      ["schema", "request", "outcome"],
      "entire raw provider response",
    );
    assert.equal(wire.schema, "vize-original-upstream-style-v1");
    assert.deepEqual(wire.request, { file, lang: expected.language, source: expected.body });
    const result = object(actual.outcome, "whole projected native result");
    if (expected.expected === "compiled") {
      compiled += 1;
      keys(
        result,
        ["kind", "provider", "css", "rawMap", "association", "reportedDependencies"],
        "complete native output",
      );
      assert.equal(result.kind, "compiled");
      assert.deepEqual(result.provider, provider);
      assert.equal(result.css, reference.css);
      assert.equal(result.rawMap, reference.rawMap);
      assert.deepEqual(result.reportedDependencies, reference.reportedDependencies);
      const association = expectedAssociation(reference.parsedMap, expected);
      assert.deepEqual(result.association, association);
      if (result.rawMap !== null) {
        maps += 1;
        sources += array(
          object(reference.parsedMap, "full map").sources,
          "all source entries",
        ).length;
      }
      assert.deepEqual(wire.outcome, {
        kind: "compiled",
        provider,
        output: {
          css: result.css,
          sourceMap: { raw: result.rawMap, association },
          reportedDependencies: result.reportedDependencies,
        },
      });
      assert.equal(err.length, 0);
    } else {
      errors += 1;
      keys(result, ["kind", "provider", "error"], "complete native domain error");
      assert.equal(result.kind, "error");
      assert.deepEqual(result.provider, provider);
      const error = expectedError(reference.error);
      assert.deepEqual(result.error, error);
      assert.deepEqual(wire.outcome, { kind: "failed", provider, error });
      const diagnostic = object(error, "complete diagnostic");
      const text = string(diagnostic.text, "whole text");
      const stack =
        diagnostic.stack === null ? null : string(diagnostic.stack, "whole unchanged stack");
      assertStderrBytes(err, text + "\n" + (stack === null || stack === text ? "" : stack + "\n"));
    }
  }
  assert.deepEqual(
    { compiled, errors, maps, sources },
    { compiled: 32, errors: 4, maps: 31, sources: 32 },
  );
  return {
    rows: 36,
    compiled,
    domainErrors: errors,
    maps,
    sources,
    fullCodeRawMapsImportsNativeDiagnosticsAndStreamsCompared: true,
    originalSourceAttributesOrderSpansAndVersionsChecked: true,
    selectedGroupsNaturallyDrained: true,
    fallbackOrUnknownOutcomesAccepted: 0,
    classCompletenessGranted: false,
    mapCompositionGranted: false,
  };
}
