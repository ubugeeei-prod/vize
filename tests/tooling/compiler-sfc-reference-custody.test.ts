import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compilerApiRows, loadCompilerApiManifest } from "../differential/compiler-api.ts";
import { sha256 } from "../differential/harness.mjs";
import type { JsonObject, JsonValue } from "../differential/compiler-api-types.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifestPath = path.join(
  root,
  "tests/_fixtures/differential/compiler/sfc-fix-history.manifest.json",
);
const loaded = loadCompilerApiManifest(manifestPath, root);
const changes = [
  {
    name: "dynamic-loop-ref-for",
    imports: ["ref"],
    code: "98449c037f91849bb4e1e727c5163b16eb39c23715ca1cb34ef2f6334e49d3d0",
  },
  { name: "computed-component-unref", imports: ["computed", "h", "ref"], code: null },
  { name: "custom-directive-child-patch", imports: ["ref"], code: null },
  {
    name: "dual-script-inline-type-only-imports",
    imports: [],
    code: "ac728bbd1a4fb03147a289f4823fddd9aee6dd053ce43229649abc6ea2003df3",
  },
  {
    name: "separate-template-authored-render-binding",
    imports: ["ref"],
    code: "1098ca8077af2d54b6f7ed810f8b6d9ecef6750fd90a1c1b59f45c48bc4ca765",
  },
  { name: "counter-source-map", imports: ["ref"], code: null },
];
type Change = (typeof changes)[number];

function object(value: JsonValue | undefined): JsonObject {
  assert(value && typeof value === "object" && !Array.isArray(value));
  return value as JsonObject;
}

function read(relative: string): JsonObject {
  return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8")) as JsonObject;
}

function fixtureFor(name: string) {
  const fixture = loaded.cases.find((candidate) => candidate.id === `compiler/sfc/${name}`);
  assert(fixture?.currentReference);
  return { fixture, current: fixture.currentReference };
}

function records(change: Change) {
  const { fixture, current } = fixtureFor(change.name);
  const chain = [fixture.reference, ...(fixture.referenceHistory ?? []), current];
  const index = chain.findIndex(({ path }) =>
    path.endsWith(`${change.name}.api-67ef0.expected.json`),
  );
  const before = chain[index - 1];
  const after = chain[index];
  assert(before && after, `${change.name}: reviewed reference missing from its history`);
  return { before: read(before.path), after: read(after.path) };
}

// This is a finite verifier for six saved postimages. It does not normalize a
// compiler observation or alter a harness comparison. Rust independently
// compares all three changed complete modules with their archived JS trees.
function assertReviewedChange(change: Change, before: JsonObject, after: JsonObject) {
  const admitted = structuredClone(before);
  const combined = change.name === "counter-source-map";
  const previous = object(combined ? admitted.compileResult : admitted);
  const current = object(combined ? after.compileResult : after);
  const previousResult = object(previous.Ok),
    currentResult = object(current.Ok);
  const bindings = object(object(previousResult.bindings).bindings);
  const nextBindings = object(object(currentResult.bindings).bindings);
  for (const name of change.imports) {
    assert.equal(bindings[name], "setup-maybe-ref");
    assert.equal(nextBindings[name], "setup-const");
    bindings[name] = "setup-const";
  }
  if (change.code !== null) {
    assert.equal(typeof currentResult.code, "string");
    assert.equal(sha256(Buffer.from(currentResult.code as string)), change.code);
    previousResult.code = currentResult.code;
  }
  assert.deepEqual(after, admitted, `${change.name}: an unreviewed full-packet field changed`);
}

void test("six current SFC captures admit only the reviewed binding entries and complete module spellings", () => {
  assert.equal(changes.length, 6);
  for (const change of changes) {
    const { before, after } = records(change);
    assertReviewedChange(change, before, after);
  }
});

void test("the directive reference preserves the complete result with string children", () => {
  const { fixture, current } = fixtureFor("custom-directive-child-patch");
  const previous = fixture.referenceHistory?.at(-1);
  assert(previous, "custom-directive-child-patch: reference history missing");
  assert(previous.path.endsWith("custom-directive-child-patch.api-67ef0.expected.json"));
  assert(current.path.endsWith("custom-directive-child-patch.directive-text-14811.expected.json"));

  const expected = read(previous.path);
  const result = object(expected.Ok);
  assert(typeof result.code === "string");
  const importWithHelper = ', createTextVNode as _createTextVNode } from "vue"';
  const arrayChildren = 'null, [\n    _createTextVNode("content")\n  ], 512';
  assert.equal(result.code.split(importWithHelper).length, 2);
  assert.equal(result.code.split(arrayChildren).length, 2);
  result.code = result.code
    .replace(importWithHelper, ' } from "vue"')
    .replace(arrayChildren, 'null, "content", 512');
  assert.deepEqual(read(current.path), expected);
});

void test("six SFC successor guards reject changes to code, maps and every other public result facet", () => {
  for (const change of changes) {
    const { before, after } = records(change);
    for (const field of [
      "code",
      "css",
      "map",
      "errors",
      "warnings",
      "macroArtifacts",
      "bindings",
      "extra",
    ]) {
      const mutated = structuredClone(after);
      const result = object(
        object(change.name === "counter-source-map" ? mutated.compileResult : mutated).Ok,
      );
      result[field] = field === "code" ? `${result.code as string}\n` : "unreviewed mutation";
      assert.throws(() => assertReviewedChange(change, before, mutated), `${change.name}/${field}`);
    }
    if (change.name === "counter-source-map") {
      for (const field of ["options", "entrypoint", "id", "extra"]) {
        const mutated = structuredClone(after);
        mutated[field] = "unreviewed invocation mutation";
        assert.throws(() => assertReviewedChange(change, before, mutated));
      }
    }
  }
});

void test("the complete SFC observer refuses changed authored inputs and still detects changed maps", () => {
  const packet = () => ({
    schema: loaded.contract.packetSchema,
    version: 1,
    cases: loaded.cases.map((fixture) => ({
      id: fixture.id,
      source: fixture.input.toString(),
      entrypoint: fixture.entrypoint,
      options: fixture.originalOptions,
      result: structuredClone(fixture.expected),
    })),
  });
  const attempts = (value: ReturnType<typeof packet>) => {
    const stdout = Buffer.from(JSON.stringify(value));
    const attempt = {
      argv: ["--observe"],
      exitStatus: 0,
      signal: null,
      processError: null,
      stdoutBase64: stdout.toString("base64"),
      stderrBase64: "",
      stdoutSha256: sha256(stdout),
    };
    return [attempt, structuredClone(attempt)];
  };
  for (const change of changes) {
    const changedSource = packet();
    const index = changedSource.cases.findIndex((row) => row.id === `compiler/sfc/${change.name}`);
    changedSource.cases[index].source += "\n";
    assert(
      compilerApiRows(loaded, attempts(changedSource), null).every(
        (row) => row.legacy.state === "failed",
      ),
    );
    const changedMap = packet();
    object(changedMap.cases[index].result.Ok).map = "unreviewed map mutation";
    const rows = compilerApiRows(loaded, attempts(changedMap), null);
    assert.equal(rows[index].legacy.verdict, "baseline-drift");
    assert.equal(rows.filter((row) => row.legacy.verdict === "matched-reference").length, 9);
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sfc-capture-input-custody-"));
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.cases[2].inputs.files[0].sha256 = "0".repeat(64);
    const candidate = path.join(directory, "manifest.json");
    fs.writeFileSync(candidate, JSON.stringify(manifest));
    assert.throws(
      () => loadCompilerApiManifest(candidate, root),
      /immutable artifact SHA256 mismatch/u,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
