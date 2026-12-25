import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { array, decode, json, object, parse, string, type Json } from "./literal-style-io.ts";
import { cases } from "./inputs.ts";
import { assertStderrBytes, compareNative, expectedInput } from "./native-comparison.ts";
import { diagnosticFromAst, expectedAssociation, hostedReference } from "./reference-contract.ts";
import {
  dataPrefix,
  docNames,
  referenceInstall,
  referencePhysicalProject,
  requestTests,
  runtimeTests,
} from "./protocol.ts";
import { assertDocSourceNames, docSummary, selectedSummary } from "./runtime-summary.ts";
import { assertRegistryExtension, assertRegistryRows } from "./source-guard.ts";
const source =
  process.env.VIZE_UPSTREAM_PROTOCOL_SOURCE ??
  resolve(fileURLToPath(new URL("../../../../..", import.meta.url)));
const input = cases(parse(readFileSync(join(source, dataPrefix, "inputs.json"))));
const bundle = object(
  parse(readFileSync(join(source, dataPrefix, "bundle.json"))),
  "frozen test contract",
);
const references = array(bundle.rows, "all frozen rows").map((row, index) => {
  const fixture = input.at(index);
  assert(fixture !== undefined);
  return hostedReference(row, fixture, {
    installation: referenceInstall,
    physicalProject: referencePhysicalProject,
  });
});
const providers: Json[] = input.map((row) => ({
  package: row.language === "scss" || row.language === "sass" ? "sass" : row.language,
  resolvedEntry: "/synthetic/source-control-only",
  reportedVersion: "not-native-evidence",
}));
function syntheticCapture(): Json {
  const rows = input.map((row, index) => {
    const reference = object(references[index], "frozen row");
    const provider = providers[index];
    assert(provider !== undefined);
    let outcome: Json;
    let wire: Json;
    let stderr = "";
    if (row.expected === "compiled") {
      const association = expectedAssociation(reference.parsedMap, row);
      outcome = json({
        kind: "compiled",
        provider,
        css: reference.css,
        rawMap: reference.rawMap,
        association,
        reportedDependencies: reference.reportedDependencies,
      });
      wire = json({
        kind: "compiled",
        provider,
        output: {
          css: reference.css,
          sourceMap: { raw: reference.rawMap, association },
          reportedDependencies: reference.reportedDependencies,
        },
      });
    } else {
      const native = object(reference.error, "complete reference error");
      const fields: Record<string, Json> = {};
      for (const [name, value] of Object.entries(
        object(native.publicNativeFields, "independent fields"),
      ))
        fields[name] = name === "span" ? json(value) : diagnosticFromAst(value);
      const error = json({
        text: native.text,
        message: native.message,
        name: native.name,
        stack: native.stack,
        fields,
      });
      outcome = { kind: "error", provider, error };
      wire = { kind: "failed", provider, error };
      const text = string(native.text, "whole synthetic native text");
      const stack = native.stack === null ? null : string(native.stack, "whole synthetic stack");
      stderr = text + "\n" + (stack === null || stack === text ? "" : stack + "\n");
    }
    const response = Buffer.from(
      JSON.stringify({
        schema: "vize-original-upstream-style-v1",
        request: { file: reference.file, lang: row.language, source: row.body },
        outcome: wire,
      }),
    );
    const err = Buffer.from(stderr);
    return json({
      id: row.id,
      expected: row.expected,
      file: reference.file,
      source: row.source,
      input: expectedInput(row),
      process: {
        status: { code: 0, success: true, display: "exit status: 0" },
        stdout: [],
        stderr: [...err],
        response: [...response],
        stdoutBytes: 0,
        stderrBytes: err.length,
        responseBytes: response.length,
        timedOut: false,
        groupDrained: true,
        forcedCleanup: false,
        rawComplete: true,
      },
      outcome,
    });
  });
  return {
    schema: "vize-upstream-produced-capture-v1",
    expectedRows: 36,
    complete: true,
    rows,
    error: null,
  };
}
await test("the full 36-row source contract covers maps errors aliases imports empty output and original provenance", () => {
  const result = object(
    compareNative(syntheticCapture(), input, references, providers),
    "synthetic source control only",
  );
  assert.deepEqual(
    [result.rows, result.compiled, result.domainErrors, result.maps, result.sources],
    [36, 32, 4, 31, 32],
  );
  assert.equal(result.classCompletenessGranted, false);
  assert.equal(result.mapCompositionGranted, false);
});
await test("changed code raw map diagnostic tags source version order and forced cleanup are refused", () => {
  for (const change of [
    "code",
    "map",
    "diagnostic",
    "input",
    "order",
    "cleanup",
    "partial",
    "utf8",
    "stdout",
    "stderr-bom",
  ]) {
    const packet = object(syntheticCapture(), "synthetic packet");
    const rows = array(packet.rows, "synthetic rows");
    const first = object(rows.at(0), "first row");
    if (change === "code") object(first.outcome, "result").css = "changed";
    if (change === "map") object(first.outcome, "result").rawMap = "{}";
    if (change === "input") object(first.input, "input").versionMatches = false;
    if (change === "order") rows.reverse();
    if (change === "cleanup") object(first.process, "process").forcedCleanup = true;
    if (change === "partial") packet.complete = false;
    if (change === "utf8") {
      const process = object(first.process, "process");
      const response = Buffer.from(
        array(process.response, "response").map((value) => {
          assert(typeof value === "number");
          return value;
        }),
      );
      const at = response.indexOf(Buffer.from("vize-original"));
      assert(at > 0);
      response[at] = 255;
      process.response = [...response];
      assert.equal(process.responseBytes, response.length);
      assert.throws(() => compareNative(packet, input, references, providers), {
        code: "ERR_ENCODING_INVALID_ENCODED_DATA",
      });
      continue;
    }
    if (change === "stdout") {
      const process = object(first.process, "process");
      process.stdout = [239, 187, 191];
      process.stdoutBytes = 3;
    }
    if (change === "stderr-bom") {
      const row = rows.find((value) => object(value, "row").id === "error-less");
      const process = object(object(row, "row").process, "process");
      process.stderr = [239, 187, 191, ...array(process.stderr, "stderr")];
      process.stderrBytes = array(process.stderr, "stderr").length;
      assert.throws(
        () => compareNative(packet, input, references, providers),
        /stderr byte parity/,
      );
      continue;
    }
    if (change === "diagnostic") {
      const row = rows.find((value) => object(value, "row").id === "error-less");
      assert(row !== undefined);
      const actual = object(row, "row");
      const error = object(object(actual.outcome, "error outcome").error, "diagnostic");
      object(error.fields, "all original fields").callLine = "NaN";
      const process = object(actual.process, "process");
      const wire = object(
        parse(
          Buffer.from(
            array(process.response, "response").map((value) => {
              assert(typeof value === "number");
              return value;
            }),
          ),
        ),
        "whole wire",
      );
      const wireError = object(object(wire.outcome, "wire outcome").error, "wire error");
      object(wireError.fields, "all wire fields").callLine = "NaN";
      const response = Buffer.from(JSON.stringify(wire));
      process.response = [...response];
      process.responseBytes = response.length;
    }
    assert.throws(() => compareNative(packet, input, references, providers), change);
  }
});
await test("exact runtime names and both two-member Rustdoc groups cannot be skipped or substituted", () => {
  const rust = readFileSync(join(source, "crates/vize/src/upstream_style.rs"));
  assertDocSourceNames(rust, docNames);
  for (const selected of docNames) {
    const wrong = docNames.map((name) =>
      name === selected
        ? name.replace(
            /\(line ([0-9]+)\)/,
            (_text: string, digits: string) => "(line " + (Number(digits) + 1) + ")",
          )
        : name,
    );
    assert.throws(() => assertDocSourceNames(rust, wrong), /owning source Rustdoc fence line/);
  }
  const requests =
    requestTests.map((name) => `test ${name} ... ok`).join("\n") +
    "\ntest result: ok. 5 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out;\n";
  selectedSummary(Buffer.from(requests), requestTests);
  assert.throws(() =>
    selectedSummary(Buffer.from(requests.replace("5 passed", "4 passed")), requestTests),
  );
  const runtime =
    runtimeTests.map((name) => `test ${name} ... ok`).join("\n") +
    "\ntest result: ok. " +
    runtimeTests.length +
    " passed; 0 failed; 0 ignored; 0 measured; 100 filtered out;\n";
  selectedSummary(Buffer.from(runtime), runtimeTests);
  assert.throws(() =>
    selectedSummary(
      Buffer.from(runtime.replace(runtimeTests.at(0) ?? "", "unknown")),
      runtimeTests,
    ),
  );
  const docs =
    docNames.map((name) => `test ${name} ... ok`).join("\n") +
    "\ntest result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 3 filtered out;\ntest result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 4 filtered out;\n";
  docSummary(Buffer.from(docs), docNames);
  assert.throws(() => docSummary(Buffer.from(docs.replace("2 passed", "0 passed")), docNames));
  assert.throws(() => docSummary(Buffer.from(docs.replace(" - compile fail", "")), docNames));
});
await test("native AST distinguishes lossless optional values and foreign sources or caller frames never disappear", () => {
  assert.deepEqual(diagnosticFromAst({ kind: "nan" }), { $native: "non-finite", value: "NaN" });
  assert.deepEqual(diagnosticFromAst({ kind: "undefined" }), { $native: "undefined" });
  assert.equal(diagnosticFromAst({ kind: "string", text: "NaN" }), "NaN");
  const diagnostic = "complete diagnostic\n";
  assertStderrBytes(Buffer.from(diagnostic), diagnostic);
  assert.throws(
    () =>
      assertStderrBytes(
        Buffer.concat([Buffer.from([239, 187, 191]), Buffer.from(diagnostic)]),
        diagnostic,
      ),
    /stderr byte parity/,
  );
  const row = input.find((row) => row.id === "error-scss");
  assert(row !== undefined);
  const raw = array(bundle.rows, "rows").find((value) => object(value, "row").caseId === row.id);
  assert(raw !== undefined);
  const changed = object(json(raw), "copied row");
  const error = object(changed.error, "error");
  const frames = string(error.stack, "original full stack").split("\n");
  const indices = frames.flatMap((line, index) => (line.startsWith("    at ") ? [index] : []));
  assert.equal(indices.length, 10);
  const first = indices.at(0);
  assert(first !== undefined);
  frames[first] = "    at unknown (/foreign/caller.js:1:1)";
  assert.equal(frames.filter((line) => line.startsWith("    at ")).length, 10);
  error.stack = frames.join("\n");
  assert.throws(
    () =>
      hostedReference(changed, row, {
        installation: referenceInstall,
        physicalProject: referencePhysicalProject,
      }),
    /unknown\/caller stack frame is refused/,
  );
  const compiled = input.at(0);
  assert(compiled !== undefined);
  assert.throws(() => expectedAssociation({ sources: ["foreign.vue"] }, compiled));
});
await test("helper custody admits only seven enforced additions and preserves every existing row", () => {
  const header = ["# one", "# two", "# three", "# four", "path\tdigests\tclass\towners"];
  const legacy = "old/source.ts\tsha256:" + "1".repeat(64) + "\tenforced\told/pin.json";
  const base = Buffer.from([...header, legacy, ""].join("\n"));
  const files = Array.from({ length: 7 }, (_, index) => ({
    name: "helper-" + String.fromCharCode(97 + index) + ".ts",
    sha256: "2".repeat(64),
  }));
  const additions = files.map(
    (row) =>
      "tools/ci/workflows/07-upstream-style-products/scripts/" +
      row.name +
      "\tsha256:" +
      row.sha256 +
      "\tenforced\ttools/ci/workflows/07-upstream-style-products/scripts/helper-origin.json",
  );
  const valid = Buffer.from([...header, ...[legacy, ...additions].sort(), ""].join("\n"));
  assertRegistryExtension(base, valid, files);
  // A real later product source already owns the seven rows and unrelated
  // additions. Rebinding preserves that whole table byte for byte.
  const newerRow = "new/source.ts\tsha256:" + "3".repeat(64) + "\tenforced\tnew/pin.json";
  const owning = Buffer.from(
    [...header, ...[legacy, newerRow, ...additions].sort(), ""].join("\n"),
  );
  assertRegistryExtension(owning, owning, files);
  const generated = Buffer.from(owning.toString().replace("path\tdigests\tclass\towners\n", ""));
  assertRegistryExtension(generated, generated, files);
  assertRegistryRows(generated, files);
  assert.throws(() => assertRegistryExtension(generated, owning, files));
  assert.throws(() => assertRegistryExtension(owning, generated, files));
  assert.throws(() => assertRegistryExtension(owning, valid, files));
  assert.throws(() =>
    assertRegistryExtension(owning, Buffer.from(owning.toString() + "\n"), files),
  );
  const first = additions.at(0);
  assert(typeof first === "string");
  const partial = Buffer.from([...header, legacy, first, ""].join("\n"));
  assert.throws(() => assertRegistryExtension(partial, valid, files), /all or none/);
  const duplicate = Buffer.from([...header, legacy, ...additions, first, ""].join("\n"));
  assert.throws(() => assertRegistryExtension(duplicate, duplicate, files), /duplicate/);
  const changedPin = Buffer.from(owning.toString().replace(first, first + " changed"));
  assert.throws(
    () => assertRegistryExtension(changedPin, changedPin, files),
    /registration changed/,
  );
  for (const changed of [
    Buffer.from(valid.toString("utf8").replace("old/source.ts", "changed/source.ts")),
    Buffer.from(valid.toString("utf8").replaceAll("\tenforced\t", "\trecord-only\t")),
    Buffer.from(valid.toString("utf8").replace(legacy + "\n", "")),
    Buffer.from(valid.toString("utf8") + "extra/source.ts\n"),
  ])
    assert.throws(() => assertRegistryExtension(base, changed, files));
  assert.throws(() => assertRegistryExtension(base, valid, files.slice(1)));
});
await test("current-source registry keeps unrelated rows yet requires each exact helper row once", () => {
  const header = ["# one", "# two", "# three", "# four", "path\tdigests\tclass\towners"];
  const table = (rows: readonly string[]): Buffer =>
    Buffer.from([...header, ...[...rows].sort(), ""].join("\n"));
  const files = Array.from({ length: 7 }, (_, index) => ({
    name: "helper-" + String.fromCharCode(97 + index) + ".ts",
    sha256: "2".repeat(64),
  }));
  const additions = files.map(
    (row) =>
      "tools/ci/workflows/07-upstream-style-products/scripts/" +
      row.name +
      "\tsha256:" +
      row.sha256 +
      "\tenforced\ttools/ci/workflows/07-upstream-style-products/scripts/helper-origin.json",
  );
  // Later main sources add and change their own unrelated rows.
  const unrelated = [
    "old/source.ts\tsha256:" + "4".repeat(64) + "\tenforced\told/pin.json",
    "new/source.ts\tsha256:" + "3".repeat(64) + "\trecord-only\tnew/pin.json",
  ];
  assertRegistryRows(table([...unrelated, ...additions]), files);
  const first = additions.at(0);
  assert(typeof first === "string");
  assert.throws(
    () => assertRegistryRows(table([...unrelated, ...additions.slice(1)]), files),
    /registers each helper once/,
  );
  assert.throws(
    () => assertRegistryRows(table([...unrelated, ...additions, first]), files),
    /registers each helper once/,
  );
  for (const changed of [
    first.replace("\tenforced\t", "\trecord-only\t"),
    first.replace("2".repeat(64), "5".repeat(64)),
    first + " extra/owner.json",
  ])
    assert.throws(
      () => assertRegistryRows(table([...unrelated, changed, ...additions.slice(1)]), files),
      /registration changed/,
    );
  assert.throws(() => assertRegistryRows(table([...unrelated, ...additions]), files.slice(1)));
  assert.throws(() => assertRegistryRows(Buffer.from([...additions, ""].join("\n")), files));
});
await test("original valueless attribute spans keep the owning scanner's separator bytes", () => {
  for (const fixture of input) {
    const expected = object(expectedInput(fixture), "whole expected original input");
    const attrs = array(expected.attrs, "all original attrs");
    const scoped = object(attrs.at(1), "original valueless attribute");
    const span = array(scoped.span, "original whole attribute span");
    const [start, end] = span;
    assert(typeof start === "number" && typeof end === "number");
    assert.equal(scoped.value, null);
    assert.equal(decode(Buffer.from(fixture.source).subarray(start, end)), "scoped ");
    assert.equal(end, array(object(attrs.at(2), "following module").span, "following span").at(0));
  }
  const packet = object(syntheticCapture(), "source-only control");
  const first = object(array(packet.rows, "all source rows").at(0), "first row");
  const attrs = array(object(first.input, "input").attrs, "all attrs");
  const scoped = object(attrs.at(1), "scoped attribute");
  const span = array(scoped.span, "span");
  const end = span.at(1);
  assert(typeof end === "number");
  span[1] = end - 1;
  assert.throws(() => compareNative(packet, input, references, providers));
});
await test("Less normalized source content retains its typed refusal and the full raw map", () => {
  const fixture = input.find((row) => row.id === "unicode-less");
  assert(fixture !== undefined && fixture.body.includes("\r\n"));
  const reference = object(references[input.indexOf(fixture)], "fixed independent Less reference");
  const map = object(reference.parsedMap, "complete unchanged Less source map");
  const content = array(map.sourcesContent, "full reference source contents").at(0);
  assert.equal(content, fixture.body.replace(/\r\n/g, "\n"));
  assert.notEqual(content, fixture.body);
  assert.deepEqual(expectedAssociation(map, fixture), {
    kind: "refused",
    issue: "EntrypointContentMismatch",
  });
  assert.equal(reference.rawMap, JSON.stringify(map));
  const packet = object(syntheticCapture(), "full source-only contract");
  const actual = array(packet.rows, "all rows").find(
    (value) => object(value, "row").id === fixture.id,
  );
  const actualRow = object(actual, "Less row");
  const outcome = object(actualRow.outcome, "complete Less result");
  assert.equal(outcome.rawMap, reference.rawMap);
  const wrong = { kind: "body", sources: [] };
  outcome.association = wrong;
  const process = object(actualRow.process, "Less process");
  const wire = object(
    parse(
      Buffer.from(
        array(process.response, "response").map((value) => {
          assert(typeof value === "number");
          return value;
        }),
      ),
    ),
    "whole Less wire",
  );
  const output = object(object(wire.outcome, "wire result").output, "wire output");
  const sourceMap = object(output.sourceMap, "unchanged raw Less map");
  assert.equal(sourceMap.raw, reference.rawMap);
  sourceMap.association = wrong;
  const bytes = Buffer.from(JSON.stringify(wire));
  process.response = [...bytes];
  process.responseBytes = bytes.length;
  assert.throws(
    () => compareNative(packet, input, references, providers),
    /EntrypointContentMismatch/,
  );
});
