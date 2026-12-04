import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PerformanceBudget, completionDeadlineRefusal, decodeStreams, parseCpuList, parseProcStat, descendantIdentities } from "./runtime.mts";
import { controllerIdentity, freshOutput, finishWithinBudget, parseValgrindPackage } from "./custody.mts";
import { array, parse, record } from "./guards.mts";

test("aggregate and per-child budgets only narrow; completion remains authoritative", () => {
  let now = 0n; const budget = new PerformanceBudget(() => now, 10, 5);
  assert.equal(budget.timeout(), 5); now = 7_000_000n; assert.equal(budget.timeout(), 3);
  now = 11_000_000n; assert.throws(() => budget.timeout());
  assert.throws(() => new PerformanceBudget(() => 0n, 4_500_001));
  assert.equal(completionDeadlineRefusal(0n, 6_000_000n, 5, null), "frozen command deadline exceeded at completion; raw failed prefix retained");
});
test("a prior command or stream refusal is never replaced by a later deadline", () => {
  assert.equal(completionDeadlineRefusal(0n, 10_000_000n, 5, "first refusal"), "first refusal");
  assert.equal(decodeStreams(Buffer.from([0xff]), Buffer.alloc(0)).refusal, "invalid UTF8; raw retained");
});
test("actual affinity lists reject empty, overlapping and reversed CPU ranges", () => {
  assert.deepEqual(parseCpuList("0-2,4"), [0, 1, 2, 4]);
  for (const value of ["", "2-1", "0-2,2", "0,a"]) assert.throws(() => parseCpuList(value));
});
test("descendant custody preserves start identity and process-group membership", () => {
  // Linux stat field22 is starttime; fields6..21 are irrelevant here.
  const row = parseProcStat("123 (name with spaces) " + ["S", "9", "123", ...Array<string>(16).fill("0"), "77", "0"].join(" "));
  assert.equal(row.pid, 123); assert.equal(row.start, "77");
  assert.deepEqual(descendantIdentities([row, { pid: 124, parent: 123, group: 124, start: "78", state: "S" }], 123).map(value => value.pid), [124]);
});
test("fresh output refuses owner roots and symlink parents before mutation", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-resident-custody-")));
  try {
    const owner = join(root, "owner"); mkdirSync(owner);
    const nested = join(owner, "new-output"); assert.throws(() => freshOutput(nested, [owner])); assert.equal(existsSync(nested), false);
    const alias = join(root, "alias"); symlinkSync(owner, alias);
    assert.throws(() => freshOutput(join(alias, "new-output"), [owner])); assert.equal(existsSync(nested), false);
    assert.equal(freshOutput(join(root, "separate"), [owner]), join(root, "separate"));
  } finally { rmSync(root, { recursive: true }); }
});
test("final synchronous work after the last child cannot escape aggregate refusal", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-resident-deadline-")));
  try {
    let now = 0n; const budget = new PerformanceBudget(() => now, 10, 5);
    assert.equal(budget.timeout(), 5); now = 11_000_000n;
    assert.throws(() => finishWithinBudget(budget, root));
    assert.equal(existsSync(join(root, "driver-deadline-refusal.json")), true);
  } finally { rmSync(root, { recursive: true }); }
});
test("physical controller closure authenticates every helper before accepting a manifest", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-resident-controller-")));
  try {
    const prefix = join(root, "tools/qualification/l3-resident/performance"); mkdirSync(prefix, { recursive: true });
    for (const file of ["build.mts", "measure.mts", "runtime.mts", "schema.mts", "guards.mts", "custody.mts", "runtime.test.mts", "manifest.json"]) copyFileSync(new URL("./" + file, import.meta.url), join(prefix, file));
    assert.equal(controllerIdentity(root).manifest.schema, "vize.resident-controller.v1");
    writeFileSync(join(prefix, "guards.mts"), "unreviewed helper");
    assert.throws(() => controllerIdentity(root));
  } finally { rmSync(root, { recursive: true }); }
});
test("instrumentation package identity retains the actual version and exact amd64 owner", () => {
  assert.deepEqual(parseValgrindPackage("valgrind\t1:3.22.0-0ubuntu3.26.04.1\tamd64\n"), { name: "valgrind", version: "1:3.22.0-0ubuntu3.26.04.1", architecture: "amd64" });
  assert.equal(parseValgrindPackage("valgrind:amd64\t3.22.0-0ubuntu3\tamd64\n").name, "valgrind:amd64");
});
test("missing, foreign and extra package-owner rows cannot authenticate build headers", () => {
  for (const row of ["", "valgrind\t3.22.0\tarm64\n", "other\t3.22.0\tamd64\n", "valgrind\t\tamd64\n", "valgrind\t3.22.0\tamd64\nextra\n"]) assert.throws(() => parseValgrindPackage(row));
});
test("fixed wall batch totals cannot become altered reads or claimed internal counters", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-resident-wall-batch-")));
  try {
    const prefix = join(root, "tools/qualification/l3-resident/performance"); mkdirSync(prefix, { recursive: true });
    for (const file of ["build.mts", "measure.mts", "runtime.mts", "schema.mts", "guards.mts", "custody.mts", "runtime.test.mts", "manifest.json"]) copyFileSync(new URL("./" + file, import.meta.url), join(prefix, file));
    const path = join(prefix, "manifest.json"), original = readFileSync(path, "utf8");
    assert.equal(record(controllerIdentity(root).manifest.wall_batch).kind, "source-derived-fixed-loop-totals");
    for (const alter of [(batch: Record<string, unknown>) => { record(array(batch.rows)[0]).public_reads = 4095; }, (batch: Record<string, unknown>) => { batch.measured_internal_pass_counters = true; }]) {
      const manifest = record(parse(original)); alter(record(manifest.wall_batch));
      writeFileSync(path, JSON.stringify(manifest));
      assert.throws(() => controllerIdentity(root), /fixed source-derived wall batch totals/u);
    }
  } finally { rmSync(root, { recursive: true }); }
});
