import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { array, json, keys, object, parse, string, type Json } from "./literal-style-io.ts";
import { project, referenceInstall, referencePhysicalProject } from "./protocol.ts";
import type { Case } from "./inputs.ts";
export type Context = { installation: string; physicalProject: string };
function locations(row: Case, context: Context): Map<string, string> {
  const table = new Map<string, string>();
  for (const leaf of [row.fileName, ...Object.keys(row.dependencies)]) {
    const logical = join(project, row.id, leaf);
    const physical = join(referencePhysicalProject, row.id, leaf);
    const hosted = join(context.physicalProject, row.id, leaf);
    for (const [from, to] of [
      [logical, logical],
      [physical, hosted],
    ]) {
      assert(from !== undefined && to !== undefined);
      table.set(from, to);
      table.set(pathToFileURL(from).href, pathToFileURL(to).href);
    }
    table.set(leaf, leaf);
  }
  return table;
}
export function hostedMap(
  raw: unknown,
  row: Case,
  context: Context,
): { raw: string | null; parsed: Json } {
  if (raw === null) return { raw: null, parsed: null };
  const native = object(parse(Buffer.from(string(raw, "complete raw map"))), "whole map");
  assert.equal(native.version, 3);
  string(native.mappings, "every mapping");
  array(native.names, "every name").forEach((value) => string(value, "name"));
  assert(
    native.sourceRoot === undefined || native.sourceRoot === null || native.sourceRoot === "",
    "unexpected map root",
  );
  const known = locations(row, context);
  const sources = array(native.sources, "all sources").map((value) => {
    const name = string(value, "map source");
    const mapped = known.get(name);
    assert(mapped !== undefined, `foreign map source ${name}`);
    return mapped;
  });
  const adjusted = { ...native, sources };
  return { raw: JSON.stringify(adjusted), parsed: json(adjusted) };
}
function stack(value: unknown, row: Case, context: Context): string | null {
  if (value === null) return null;
  const original = string(value, "complete native stack");
  assert(!row.body.includes(referenceInstall), "input cannot contain the installation path slot");
  let frames = 0;
  const output = original.split("\n").map((line) => {
    if (!line.startsWith("    at ")) {
      assert(!line.includes(referenceInstall));
      return line;
    }
    frames += 1;
    const packageName = row.language === "stylus" ? "stylus" : "sass";
    const prefix = referenceInstall + "/node_modules/" + packageName + "/";
    assert(
      line.includes(prefix) && /:\d+:\d+\)$/.test(line),
      "unknown/caller stack frame is refused",
    );
    assert.equal(line.split(prefix).length, 2);
    return line.replace(prefix, context.installation + "/node_modules/" + packageName + "/");
  });
  assert.equal(frames, 10, "all ten pinned provider frames retained");
  return output.join("\n");
}
export function hostedReference(value: unknown, row: Case, context: Context): Json {
  const ref = object(value, "whole frozen reference row");
  assert.equal(ref.caseId, row.id);
  assert.equal(ref.language, row.language);
  assert.equal(ref.body, row.body);
  assert.equal(ref.file, join(project, row.id, row.fileName));
  assert.equal(ref.kind, row.expected);
  if (ref.kind === "compiled") {
    keys(
      ref,
      [
        "kind",
        "caseId",
        "file",
        "language",
        "body",
        "css",
        "rawMap",
        "parsedMap",
        "reportedDependencies",
      ],
      "complete compiled reference",
    );
    const map = hostedMap(ref.rawMap, row, context);
    if (ref.rawMap === null) assert.equal(ref.parsedMap, null);
    else assert.deepEqual(parse(Buffer.from(string(ref.rawMap, "raw map"))), ref.parsedMap);
    const known = locations(row, context);
    const dependencies =
      ref.reportedDependencies === null
        ? null
        : array(ref.reportedDependencies, "complete imports").map((value) => {
            const name = string(value, "actual import");
            const mapped = known.get(name);
            assert(mapped !== undefined);
            return mapped;
          });
    return json({
      ...ref,
      rawMap: map.raw,
      parsedMap: map.parsed,
      reportedDependencies: dependencies,
    });
  }
  keys(ref, ["kind", "caseId", "file", "language", "body", "error"], "complete error reference");
  const error = keys(
    ref.error,
    [
      "text",
      "message",
      "name",
      "stack",
      "rawInspection",
      "publicNativeFields",
      "ownPropertyNames",
      "stackNormalization",
    ],
    "complete native diagnostic",
  );
  const inspected = string(error.rawInspection, "complete native inspection");
  // A declared installation-provenance slot only. No frames or other bytes drop.
  assert(!row.body.includes(referenceInstall));
  return json({
    ...ref,
    error: {
      ...error,
      stack: stack(error.stack, row, context),
      rawInspection: inspected.replaceAll(referenceInstall, context.installation),
    },
  });
}
export function expectedAssociation(value: unknown, row: Case): Json {
  if (value === null) return { kind: "absent" };
  const map = object(value, "actual hosted reference map");
  const known = new Map<string, { resolved: string; entrypoint: boolean }>();
  for (const leaf of [row.fileName, ...Object.keys(row.dependencies)]) {
    const file = join(project, row.id, leaf);
    const url = pathToFileURL(file).href;
    const identity = { resolved: url, entrypoint: leaf === row.fileName };
    known.set(file, identity);
    known.set(url, identity);
    known.set(leaf, identity);
  }
  const sources = array(map.sources, "all associated sources").map((value) => {
    const raw = string(value, "raw source");
    const identity = known.get(raw);
    assert(identity !== undefined, "undeclared map source has no original authority");
    return { raw, ...identity };
  });
  if (map.sourcesContent !== undefined) {
    const contents = array(map.sourcesContent, "all pinned reference source contents");
    assert.equal(contents.length, sources.length);
    const entryContents = sources.flatMap((source, index) =>
      source.entrypoint && contents[index] !== null
        ? [string(contents[index], "reference entrypoint content")]
        : [],
    );
    if (entryContents.some((content) => content !== row.body))
      return { kind: "refused", issue: "EntrypointContentMismatch" };
  }
  return { kind: "body", sources };
}
export function diagnosticFromAst(value: unknown): Json {
  const node = object(value, "independent native-value AST");
  switch (node.kind) {
    case "undefined":
      keys(node, ["kind"], "undefined");
      return { $native: "undefined" };
    case "nan":
      keys(node, ["kind"], "NaN");
      return { $native: "non-finite", value: "NaN" };
    case "positive-infinity":
      keys(node, ["kind"], "+Infinity");
      return { $native: "non-finite", value: "Infinity" };
    case "negative-infinity":
      keys(node, ["kind"], "-Infinity");
      return { $native: "non-finite", value: "-Infinity" };
    case "string":
      keys(node, ["kind", "text"], "native string");
      return string(node.text, "native text");
    case "number":
      keys(node, ["kind", "value"], "native finite number");
      assert(typeof node.value === "number" && Number.isFinite(node.value));
      return node.value;
    case "null":
      keys(node, ["kind"], "native null");
      return null;
    case "boolean":
      keys(node, ["kind", "value"], "native boolean");
      assert(typeof node.value === "boolean");
      return node.value;
    case "array": {
      keys(node, ["kind", "entries"], "every native slot");
      return array(node.entries, "native slots").map((value, index) => {
        const entry = keys(value, ["index", "present", "native"], "native slot");
        assert.equal(entry.index, index);
        assert.equal(entry.present, true, "unknown sparse holes refuse");
        return diagnosticFromAst(entry.native);
      });
    }
    default:
      throw new Error("Unexpected native diagnostic AST kind");
  }
}
