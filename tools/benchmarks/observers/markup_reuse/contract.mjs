import assert from "node:assert/strict";
import path from "node:path";

export const SOURCE_BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f";
export const SOURCE_HEAD = "f4601c2edfee871c9fbb6ed55937d9788a74ce48";
export const EXAMPLE = "markup_reuse_observer";
export const OVERLAY = `crates/vize_patina/examples/${EXAMPLE}.rs`;
export const PAIRS = 31;
export const MEMORY_PAIRS = 3;
export const CASE_COUNT = 41;

function keys(value, expected) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), expected.split(" ").sort());
}
function integer(value, minimum = 0) {
  assert(Number.isSafeInteger(value) && value >= minimum, `invalid integer ${value}`);
  return value;
}
function common(value, command, id, instrumented) {
  assert.equal(value.schema, 1);
  assert.equal(value.command, command);
  assert.equal(value.case_id, id);
  assert.equal(value.instrumented, instrumented);
  assert.equal(value.allocator, instrumented ? "counting-mimalloc" : "system");
}
export function parseReply(stdout) {
  assert.match(stdout, /^[^\r\n]+\r?\n?$/u, "observer must emit exactly one JSON line");
  return JSON.parse(stdout);
}
export function validateCases(value) {
  keys(value, "schema command cases");
  assert.equal(value.schema, 1);
  assert.equal(value.command, "list");
  assert.equal(value.cases.length, CASE_COUNT);
  const ids = new Set();
  for (const row of value.cases) {
    keys(row, "id lane registry shape rows iterations warmups");
    assert.match(row.id, /^[a-z0-9_-]+$/u);
    assert(!ids.has(row.id), "duplicate case");
    ids.add(row.id);
    assert(["jsx", "tsx", "tsrx", "prepared-tsrx"].includes(row.lane));
    assert(["default", "mixed"].includes(row.registry));
    assert(["positive", "refused-root", "zero", "syntax", "refused-region"].includes(row.shape));
    integer(row.rows);
    integer(row.iterations, 1);
    assert(row.iterations <= 1024);
    assert.equal(row.warmups, 3);
    if (row.shape === "positive" || row.shape === "refused-root") assert(row.rows > 0);
  }
  for (const lane of ["jsx", "tsx", "tsrx", "prepared-tsrx"])
    for (const registry of ["default", "mixed"])
      for (const rows of [1, 16, 128])
        assert(value.cases.some((row) => row.lane === lane && row.registry === registry && row.rows === rows && row.shape === "positive"), `missing positive ${lane}/${registry}/${rows}`);
  return value.cases;
}
export function validateCapture(value, row, instrumented) {
  keys(value, "schema command case_id allocator instrumented route cold repeat");
  common(value, "capture", row.id, instrumented);
  keys(value.route, "parser_clean roots admitted_roots refused_roots regions tsrx_state");
  assert.equal(typeof value.route.parser_clean, "boolean");
  for (const name of ["roots", "admitted_roots", "refused_roots", "regions"]) integer(value.route[name]);
  assert(["not-tsrx", "ready", "syntax", "refused"].includes(value.route.tsrx_state));
  for (const name of ["cold", "repeat"]) {
    keys(value[name], "total error_count warning_count ir lowered legacy alt_text");
    for (const amount of Object.values(value[name])) integer(amount);
    assert.equal(value[name].total, value[name].error_count + value[name].warning_count);
  }
  assert.deepEqual(value.cold, value.repeat);
  const jsx = row.lane === "jsx" || row.lane === "tsx";
  if (jsx) {
    assert.equal(value.route.tsrx_state, "not-tsrx");
    assert.equal(value.route.admitted_roots + value.route.refused_roots, value.route.roots);
  }
  if (row.shape === "positive") {
    assert(value.route.parser_clean);
    if (jsx) {
      assert.equal(value.route.roots, row.rows);
      assert.equal(value.route.admitted_roots, row.rows);
      assert.equal(value.route.refused_roots, 0);
    } else {
      assert.equal(value.route.tsrx_state, "ready");
      assert.equal(value.route.regions, row.rows);
    }
    if (row.registry === "mixed") {
      assert.equal(value.cold.ir, row.rows);
      assert.equal(value.cold.lowered, row.rows);
      assert.equal(value.cold.legacy, jsx ? row.rows : 0);
      assert.equal(value.cold.total, row.rows * (jsx ? 3 : 2));
      assert.equal(value.cold.error_count, 0);
    } else assert.equal(value.cold.alt_text, row.rows);
  }
  if (row.shape === "refused-root") {
    assert(jsx && value.route.parser_clean);
    assert.equal(value.route.refused_roots, row.rows);
    assert.equal(value.route.admitted_roots, 0);
    assert.equal(value.route.roots, row.rows);
    assert.equal(value.cold.ir, row.rows);
    assert.equal(value.cold.lowered, row.rows);
    assert.equal(value.cold.legacy, row.rows);
  }
  if (row.shape === "zero") {
    assert(value.route.parser_clean);
    assert.equal(value.route.roots + value.route.regions, 0);
    assert.equal(value.cold.total, 0);
  }
  if (row.shape === "syntax") {
    assert(!value.route.parser_clean && value.cold.error_count > 0);
    assert.equal(value.route.roots + value.route.regions, 0);
    if (!jsx) assert.equal(value.route.tsrx_state, "syntax");
  }
  if (row.shape === "refused-region") {
    assert.equal(value.route.tsrx_state, "refused");
    assert(value.route.parser_clean && value.cold.error_count > 0);
    assert.equal(value.route.regions, 0);
  }
  return value;
}
export function validateObservation(value, row, instrumented) {
  keys(value, "schema command case_id allocator instrumented cold warm");
  common(value, "observe", row.id, instrumented);
  keys(value.cold, "elapsed_ns calls peak_bytes_over_start");
  keys(value.warm, "iterations elapsed_ns calls peak_bytes_over_start");
  assert.equal(value.warm.iterations, row.iterations);
  for (const scope of [value.cold, value.warm]) {
    integer(scope.elapsed_ns, 1);
    for (const name of ["calls", "peak_bytes_over_start"])
      if (instrumented) integer(scope[name]);
      else assert.equal(scope[name], null, "ordinary host cannot invent counters");
  }
  return value;
}
export function validateMemory(value, row) {
  keys(value, "schema command case_id allocator instrumented iterations diagnostic_checksum");
  common(value, "memory", row.id, false);
  assert.equal(value.iterations, 16);
  integer(value.diagnostic_checksum);
  return value;
}
export function parsePeakRss(text) {
  const exits = [...text.matchAll(/^\s*Exit status: (\d+)\s*$/gmu)];
  assert.equal(exits.length, 1);
  assert.equal(exits[0][1], "0");
  const matches = [...text.matchAll(/^\s*Maximum resident set size \(kbytes\): (\d+)\s*$/gmu)];
  assert.equal(matches.length, 1);
  return integer(integer(Number(matches[0][1]), 1) * 1024, 1);
}
export function selectExecutable(records, source, target) {
  const terminals = records.filter((row) => row.reason === "build-finished");
  assert.equal(terminals.length, 1);
  assert.equal(terminals[0].success, true);
  assert.equal(records.at(-1), terminals[0]);
  const matches = records.filter((row) => row.reason === "compiler-artifact" && row.target?.name === EXAMPLE && row.target.kind?.includes("example") && row.executable);
  assert.equal(matches.length, 1, "one actual example executable is required");
  const artifact = matches[0];
  assert.equal(artifact.fresh, false);
  assert.equal(artifact.manifest_path, `${source}/crates/vize_patina/Cargo.toml`);
  assert.equal(artifact.target.src_path, `${source}/${OVERLAY}`);
  assert(artifact.package_id.startsWith(`path+file://${source}/crates/vize_patina#`));
  assert.equal(path.normalize(artifact.executable), artifact.executable);
  assert(artifact.executable.startsWith(`${target}/ci-opt/`));
  assert.deepEqual(artifact.features, ["retained-tsrx"]);
  assert.equal(artifact.profile.opt_level, "3");
  assert.equal(artifact.profile.test, false);
  assert.equal(artifact.profile.debug_assertions, false);
  assert.equal(artifact.profile.overflow_checks, false);
  return artifact;
}
export function assertCompletePairs(samples, cases) {
  assert.equal(samples.length, cases.length * PAIRS);
  for (const [index, row] of cases.entries())
    for (let pair = 0; pair < PAIRS; pair++) {
      const sample = samples[index * PAIRS + pair];
      assert.equal(sample.case_id, row.id);
      assert.equal(sample.pair, pair);
      assert.equal(sample.first, pair % 2 ? "head" : "base");
      validateObservation(sample.base, row, false);
      validateObservation(sample.head, row, false);
    }
}
export function median(values) {
  assert(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
