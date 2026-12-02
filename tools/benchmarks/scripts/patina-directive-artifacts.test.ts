/** Metadata admission controls over the original failed-run Cargo output, not timed work. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { directiveArtifacts } from "./patina-directive-artifacts.ts";
import { object, sha256 } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

const raw = readFileSync(new URL("./fixtures/patina-directive-cargo-609-46995562001.jsonl", import.meta.url));
assert.equal(sha256(raw), "c651d9be084073ba3e4bf1264a8097f40fac54caa8d58b0fe70f89aa6109738f");
const source = "/home/runner/_work/vize/vize/measurement-source";
const manifest = '[[bench]]\nname = "davinci_markup"\nharness = false\n';
const original = raw.toString("utf8").trimEnd().split("\n").map((line) => object(JSON.parse(line)));
function replay(change: (rows: JsonObject[]) => void = () => {}, instructionCounts = false, text = manifest) {
  const rows = structuredClone(original); change(rows);
  return directiveArtifacts(rows.map((row) => JSON.stringify(row)).join("\n"), source, text, instructionCounts);
}
function row(rows: JsonObject[], name: string): JsonObject {
  const found = rows.find((item) => item.reason === "compiler-artifact" && object(item.target).name === name); assert(found); return found;
}
test("actual Cargo bench driver test=true measures separately compiled normal libraries test=false", () => {
  const result = replay();
  assert.equal(result.artifact.profile.test, true);
  assert.equal(object(result.evidence.patina.profile).test, false);
  assert.equal(object(result.evidence.harness.profile).test, false);
  assert.deepEqual(object(result.evidence.bench.target).kind, ["bench"]);
});
test("the instrumentation predicate requires its exact harness feature (metadata model only)", () => {
  assert.throws(() => replay(() => {}, true));
  const result = replay((rows) => { row(rows, "davinci_harness").features = ["instruction-counts"]; }, true);
  assert.deepEqual(result.harnessFeatures, ["instruction-counts"]);
});
for (const name of ["vize_patina", "davinci_harness"]) {
  test(`${name} test-library substitution is refused`, () => assert.throws(() => replay((rows) => { object(row(rows, name).profile).test = true; })));
  test(`${name} unexpected features are refused`, () => assert.throws(() => replay((rows) => { row(rows, name).features = ["unexpected"]; })));
  test(`${name} unoptimized code is refused`, () => assert.throws(() => replay((rows) => { object(row(rows, name).profile).opt_level = "2"; })));
  test(`${name} debug assertions are refused`, () => assert.throws(() => replay((rows) => { object(row(rows, name).profile).debug_assertions = true; })));
}
test("wrong driver kind is refused", () => assert.throws(() => replay((rows) => { object(row(rows, "davinci_markup").target).kind = ["test"]; })));
test("a libtest driver target is refused", () => assert.throws(() => replay((rows) => { object(row(rows, "davinci_markup").target).test = true; })));
test("a different driver compilation mode is refused", () => assert.throws(() => replay((rows) => { object(row(rows, "davinci_markup").profile).test = false; })));
test("a missing normal library is refused", () => assert.throws(() => replay((rows) => { rows.splice(rows.indexOf(row(rows, "vize_patina")), 1); })));
test("a duplicate library build is refused", () => assert.throws(() => replay((rows) => { rows.push(structuredClone(row(rows, "vize_patina"))); })));
test("a foreign normal package is refused", () => assert.throws(() => replay((rows) => { row(rows, "vize_patina").package_id = "path+file:///foreign/vize_patina#0.474.0"; })));
test("a cached build cannot replace the independently clean normal build", () => assert.throws(() => replay((rows) => { row(rows, "vize_patina").fresh = true; })));
test("a changed benchmark harness is refused", () => assert.throws(() => replay(() => {}, false, manifest.replace("harness = false", "harness = true"))));
