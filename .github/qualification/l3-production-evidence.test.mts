import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invariant, ownerFences, parseHarness, parsePlan, safeRelative, validateCorpus, validateEvidence, verifyLock } from "./l3-production-evidence.mts";
import type { PlanCommand } from "./l3-production-evidence.mts";

const rawPlan: unknown = JSON.parse(readFileSync(new URL("./l3-production-plan.json", import.meta.url), "utf8"));
function command(overrides: Partial<PlanCommand> = {}): PlanCommand {
  return { id: "test-lane", kind: "test", argv: ["cargo", "test", "--locked", "--profile", "ci", "--lib", "--", "--show-output"], minimumPassed: 1, exactPassed: 1, requiredTests: ["module::case"], requiredEnv: {}, expectedPanicTests: [], ...overrides };
}
function harness(statuses: string[], counts?: { passed: number; ignored: number }): string {
  const ignored = counts?.ignored ?? 0, passed = counts?.passed ?? statuses.length;
  return `running ${statuses.length} tests\n${statuses.map(row => `test ${row}`).join("\n")}\n\ntest result: ok. ${passed} passed; 0 failed; ${ignored} ignored; 0 measured; 0 filtered out; finished in 0.01s\n`;
}
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function object(value: unknown): Record<string, unknown> {
  invariant(isObject(value), "object fixture");
  return value;
}
function changedPlan(change: (plan: Record<string, unknown>) => void): unknown {
  const value: unknown = JSON.parse(JSON.stringify(rawPlan)); const result = object(value); change(result); return result;
}

test("actual plan pins full B/C names, all positive counts and successful-output capture", () => {
  const plan = parsePlan(rawPlan);
  assert.equal(plan.lanes.baseline.commands.filter(row => row.kind === "test").reduce((n, row) => n + (row.minimumPassed ?? 0), 0), 66);
  assert.equal(plan.lanes.candidate.commands.filter(row => row.kind === "test").reduce((n, row) => n + (row.minimumPassed ?? 0), 0), 113);
  assert.equal(plan.lanes.candidate.commands.filter(row => row.kind === "doc").reduce((n, row) => n + (row.minimumPassed ?? 0), 0), 14);
  for (const lane of [plan.lanes.baseline, plan.lanes.candidate]) for (const row of lane.commands) if (row.kind === "test" || row.kind === "doc") assert.ok(row.argv.includes("--show-output") && !row.argv.includes("--nocapture"));
});
test("unknown and relaxed plans are rejected before execution", () => {
  for (const value of [null, [], "plan", {}, changedPlan(p => { p.schema = "other"; }), changedPlan(p => { object(p.corpus).closureEvidence = true; }), changedPlan(p => { object(p.corpus).exactTrackedVueFiles = 1; })]) assert.throws(() => parsePlan(value));
});
test("test command counts, locked profile, environment and owner guards cannot weaken", () => {
  for (const alteration of ["count", "profile", "env", "owner"]) {
    const value = changedPlan(p => {
      const rows = object(object(p.lanes).candidate).commands; invariant(Array.isArray(rows), "commands");
      const row = rows.map(object).find(item => alteration === "owner" ? item.kind === "doc" : item.id === "c-l3-lib"); invariant(row !== undefined, "fixture row");
      if (alteration === "count") row.minimumPassed = 0;
      if (alteration === "profile") row.argv = ["cargo", "test", "--locked", "--profile", "release", "--", "--show-output"];
      if (alteration === "env") row.requiredEnv = { VIZE_TEMPLATE_PASS_INPUTS: "unset" };
      if (alteration === "owner") row.requiredOwner = "PreparedDom";
    });
    assert.throws(() => parsePlan(value));
  }
});
test("complete single binary retains exact successful identities", () => {
  const evidence = validateEvidence(command(), harness(["module::case ... ok"]), "");
  assert.equal(evidence.passed, 1); assert.deepEqual(evidence.actualTests.map(row => row.name), ["module::case"]);
});
test("should-panic normalization preserves name, suffix and expected reason", () => {
  const lane = command({ expectedPanicTests: [{ name: "module::case", expectedSubstring: "identity mismatch" }] });
  const output = harness(["module::case - should panic ... ok"]).replace("test result:", "successes:\n---- module::case stdout ----\npanicked: identity mismatch\n\ntest result:");
  const evidence = validateEvidence(lane, output, "");
  assert.equal(evidence.actualTests[0]?.rawName, "module::case - should panic");
  assert.throws(() => validateEvidence(lane, output.replace(" - should panic", ""), ""), /genuine should-panic/);
  assert.throws(() => validateEvidence(lane, output.replace("identity mismatch", "other"), ""), /reason absent/);
});
test("successful stdout cannot forge extra harness status identities", () => {
  const output = harness(["module::case ... ok"]).replace("test result:", "successes:\n---- module::case stdout ----\ntest injected::fake ... ok\n\ntest result:");
  assert.equal(validateEvidence(command(), output, "").passed, 1);
});
test("zero, missing, duplicate, changed and extra runtime bodies fail", () => {
  for (const output of ["running 0 tests\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0s\n", "", harness(["foreign::case ... ok"]), harness(["module::case ... ok", "module::case ... ok"]), harness(["module::case ... ok", "extra::case ... ok"]), harness(["module::case ... ok"]).replace("1 passed", "2 passed"), "running 1 test\ntest module::case ... ok\n"]) assert.throws(() => validateEvidence(command(), output, ""));
});
test("runtime requires one harness while docs may have separate compile-fail groups", () => {
  const output = harness(["module::case ... ok"]) + harness(["module::second ... ok"]);
  assert.throws(() => validateEvidence(command({ minimumPassed: 2, exactPassed: 2, requiredTests: ["module::case", "module::second"] }), output, ""), /one binary/);
  const doc = command({ kind: "doc", minimumPassed: 2, exactPassed: 2, requiredTests: [], requiredOwner: "module::Owner", compileFailFenceCount: 1, positiveFenceCount: 1 });
  const docs = harness(["src/owner.rs - module::Owner (line 1) - compile fail ... ok"]) + harness(["src/owner.rs - module::Owner (line 8) ... ok"]);
  assert.equal(validateEvidence(doc, docs, "").passed, 2);
  assert.throws(() => validateEvidence(doc, docs.replace("module::Owner (line 8)", "foreign::Owner (line 8)"), ""), /qualified owner/);
  assert.throws(() => validateEvidence(doc, docs.replace(" - compile fail", ""), ""), /source fences/);
});
test("ignored cases receive no pass credit and incomplete counts fail", () => {
  const output = harness(["module::case ... ok", "profile::cost ... ignored, measured later"], { passed: 1, ignored: 1 });
  assert.equal(validateEvidence(command(), output, "").passed, 1);
  assert.throws(() => validateEvidence(command({ minimumPassed: 2, exactPassed: 2, requiredTests: ["module::case", "profile::cost"] }), output, ""), /passed count/);
  assert.throws(() => parseHarness(output.replace("0 measured", "1 measured")), /measured/);
});
test("non-test gates never produce test credit", () => {
  assert.deepEqual(validateEvidence(command({ kind: "check" }), harness(["module::case ... ok"]), ""), { passed: null, groups: [], actualTests: [], corpus: null });
});
const l3Marker = "L3 static-hoist corpus: scope=smoke closure_evidence=false files=2148 templates=2000 owners=9000 policies=3 divergences=0";
const observedMarker = "original template passes files=2148 non_utf8=0 selected=2000 recovered=1 owners=9000 contributions=300 operations=10000 remarks=200";
test("both bounded corpus markers require all2148 files and positive work", () => {
  assert.equal(validateCorpus(l3Marker, "l3").closure_evidence, "false");
  assert.equal(validateCorpus(observedMarker, "observed").files, "2148");
  for (const output of ["", l3Marker + "\n" + l3Marker, l3Marker.replace("2148", "2147"), l3Marker.replace("smoke", "canonical"), l3Marker.replace("closure_evidence=false", "closure_evidence=true"), l3Marker.replace("owners=9000", "owners=0")]) assert.throws(() => validateCorpus(output, "l3"));
  assert.throws(() => validateCorpus(observedMarker.replace("remarks=200", "remarks=0"), "observed"));
});
test("corpus test success cannot silently skip its requested body", () => {
  const lane = command({ corpus: "l3" });
  assert.throws(() => validateEvidence(lane, harness(["module::case ... ok"]), ""), /mandatory corpus/);
  assert.equal(validateEvidence(lane, harness(["module::case ... ok"]) + l3Marker, "").corpus?.files, "2148");
});
test("owning documentation fences are isolated across adjacent private types", () => {
  const source = '/// first\n/// ```compile_fail\n/// invalid\n/// ```\npub struct ParsedTemplate;\n\n/// second\n/// ```no_run\n/// valid\n/// ```\n/// ```compile_fail\n/// invalid\n/// ```\n#[cfg(feature = "query")]\npub struct FrozenTemplate;';
  assert.deepEqual(ownerFences(source, "pass::template::original::ParsedTemplate"), ["compile_fail"]);
  assert.deepEqual(ownerFences(source, "pass::template::original::FrozenTemplate"), ["no_run", "compile_fail"]);
  assert.throws(() => ownerFences(source, "missing::Owner"), /not found/);
  assert.throws(() => ownerFences('/// ```\npub struct Owner;', "module::Owner"), /unclosed/);
});
const lock = 'version = 4\n\n[[package]]\nname = "pin-project-lite"\nversion = "0.2.19"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "f120c8d5021b34abd2f2ffd7ee96687cbcd6c54a3e68d86b6169f4a5cd480ffe"\n';
test("lock guard rejects the unsafe old version, a forged checksum and duplicates", () => {
  assert.equal(verifyLock(lock).version, "0.2.19");
  for (const value of [lock.replace("0.2.19", "0.2.17"), lock.replace("f120c8d5", "00000000"), lock + lock, ""]) assert.throws(() => verifyLock(value));
});
test("artifact/source relative paths cannot traverse or use shared empty paths", () => {
  assert.equal(safeRelative("davinci/vize_l4/src/lib.rs"), "davinci/vize_l4/src/lib.rs");
  for (const path of ["", "/tmp/file", "../file", "a/../file", "a//file", "a\\file", "a\0file", "./file"]) assert.throws(() => safeRelative(path));
});
