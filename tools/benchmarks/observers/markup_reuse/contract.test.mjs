import assert from "node:assert/strict";
import test from "node:test";
import {
  CASE_COUNT, EXAMPLE, OVERLAY, PAIRS,
  assertCompletePairs, median, parsePeakRss, parseReply,
  selectExecutable, validateCapture, validateCases, validateMemory, validateObservation,
} from "./contract.mjs";

const clone = (value) => structuredClone(value);

function caseTable() {
  const cases = [];
  const add = (registry, lane, shape, rows) => cases.push({
    id: `${registry}-${lane}-${shape}-${rows}`, registry, lane, shape, rows,
    iterations: rows === 0 || rows === 1 ? 64 : rows === 16 ? 8 : 1,
    warmups: 3,
  });
  for (const registry of ["default", "mixed"])
    for (const lane of ["jsx", "tsx", "tsrx", "prepared-tsrx"])
      for (const rows of [1, 16, 128]) add(registry, lane, "positive", rows);
  for (const lane of ["jsx", "tsx"])
    for (const rows of [1, 16]) add("mixed", lane, "refused-root", rows);
  for (const [registry, lane] of [["default", "jsx"], ["mixed", "jsx"], ["default", "tsrx"], ["mixed", "tsrx"], ["mixed", "prepared-tsrx"]]) add(registry, lane, "zero", 0);
  for (const [registry, lane] of [["default", "jsx"], ["mixed", "tsx"], ["default", "tsrx"], ["mixed", "prepared-tsrx"]]) add(registry, lane, "syntax", 0);
  for (const registry of ["default", "mixed"])
    for (const lane of ["tsrx", "prepared-tsrx"]) add(registry, lane, "refused-region", 1);
  assert.equal(cases.length, CASE_COUNT);
  return { schema: 1, command: "list", cases };
}

const common = (command, row, instrumented = false) => ({
  schema: 1, command, case_id: row.id, instrumented,
  allocator: instrumented ? "counting-mimalloc" : "system",
});

function observation(row, instrumented = false) {
  const scope = { elapsed_ns: 1000, calls: instrumented ? 12 : null, peak_bytes_over_start: instrumented ? 4096 : null };
  return { ...common("observe", row, instrumented), cold: clone(scope), warm: { ...scope, iterations: row.iterations } };
}

function capture(row, instrumented = false) {
  const jsx = row.lane === "jsx" || row.lane === "tsx";
  const positive = row.shape === "positive" || row.shape === "refused-root";
  const route = {
    parser_clean: row.shape !== "syntax", roots: jsx && positive ? row.rows : 0,
    admitted_roots: jsx && row.shape === "positive" ? row.rows : 0,
    refused_roots: jsx && row.shape === "refused-root" ? row.rows : 0,
    regions: !jsx && row.shape === "positive" ? row.rows : 0,
    tsrx_state: jsx ? "not-tsrx" : row.shape === "syntax" ? "syntax" : row.shape === "refused-region" ? "refused" : "ready",
  };
  const counts = { total: 0, error_count: 0, warning_count: 0, ir: 0, lowered: 0, legacy: 0, alt_text: 0 };
  if (positive) {
    if (row.registry === "mixed") {
      counts.ir = counts.lowered = row.rows;
      counts.legacy = jsx ? row.rows : 0;
      counts.total = counts.ir + counts.lowered + counts.legacy;
    } else counts.total = counts.alt_text = row.rows;
    counts.warning_count = counts.total;
  } else if (row.shape === "syntax" || row.shape === "refused-region") counts.total = counts.error_count = 1;
  return { ...common("capture", row, instrumented), route, cold: clone(counts), repeat: clone(counts) };
}

const choose = (registry, lane, shape = "positive", rows = 16) => caseTable().cases.find((row) => row.registry === registry && row.lane === lane && row.shape === shape && row.rows === rows);

function sampleTable(cases) {
  return cases.flatMap((row) => Array.from({ length: PAIRS }, (_, pair) => ({
    case_id: row.id, pair, first: pair % 2 ? "head" : "base",
    base: observation(row), head: observation(row),
  })));
}

const source = "/work/head", target = "/work/fresh-target";
function cargoRecords() {
  return [
    { reason: "compiler-artifact", fresh: false, manifest_path: `${source}/crates/vize_patina/Cargo.toml`, package_id: `path+file://${source}/crates/vize_patina#0.474.0`,
      target: { name: EXAMPLE, kind: ["example"], crate_types: ["bin"], src_path: `${source}/${OVERLAY}` },
      executable: `${target}/ci-opt/examples/${EXAMPLE}`, features: ["retained-tsrx"],
      profile: { opt_level: "3", test: false, debug_assertions: false, overflow_checks: false },
    },
    { reason: "build-finished", success: true },
  ];
}

function rejected(value, mutations, validate) {
  for (const mutate of mutations) {
    const altered = clone(value);
    mutate(altered);
    assert.throws(() => validate(altered), `accepted mutation: ${mutate}`);
  }
}

void test("owned catalog keeps all41 cases and every positive input stratum", () => {
  const table = caseTable();
  assert.equal(validateCases(table).length, CASE_COUNT);
  rejected(table, [
    (v) => v.cases.pop(),
    (v) => v.cases.push(clone(v.cases[0])),
    (v) => { v.cases.at(-1).id = v.cases[0].id; },
    (v) => { v.cases[0].shape = "zero"; v.cases[0].rows = 0; },
    (v) => { v.cases[0].id = "../other"; },
    (v) => { v.cases[0].iterations = 0; },
    (v) => { v.cases[0].iterations = Number.MAX_SAFE_INTEGER + 1; },
    (v) => { v.cases[0].warmups = 2; },
    (v) => { v.cases[0].unknown = true; },
  ], validateCases);
});

void test("every ordered alternating pair and both complete observation arms are required", () => {
  const cases = [choose("default", "jsx"), choose("mixed", "prepared-tsrx")];
  const samples = sampleTable(cases);
  assert.doesNotThrow(() => assertCompletePairs(samples, cases));
  rejected(samples, [
    (v) => v.pop(),
    (v) => v.push(clone(v[0])),
    (v) => { v[2] = clone(v[1]); },
    (v) => { [v[1], v[2]] = [v[2], v[1]]; },
    (v) => { v[2].first = "head"; },
    (v) => { v[2].case_id = "unknown"; },
    (v) => { delete v[2].head; },
    (v) => { v[2].head.cold.elapsed_ns = 0; },
    (v) => { v[2].base.warm.iterations += 1; },
    (v) => { v[2].head.case_id = cases[1].id; },
  ], (value) => assertCompletePairs(value, cases));
});

void test("normal observations never invent counters and instrumented windows contain real numeric fields", () => {
  const row = choose("mixed", "jsx");
  const normal = observation(row), instrumented = observation(row, true);
  assert.doesNotThrow(() => validateObservation(normal, row, false));
  assert.doesNotThrow(() => validateObservation(instrumented, row, true));
  rejected(normal, [
    (v) => { v.cold.calls = 0; }, (v) => { v.warm.peak_bytes_over_start = 0; },
    (v) => { v.allocator = "counting-mimalloc"; }, (v) => { v.instrumented = true; },
    (v) => { v.cold.elapsed_ns = -1; }, (v) => { v.warm.elapsed_ns = 0.5; },
    (v) => { v.cold.elapsed_ns = Number.MAX_SAFE_INTEGER + 1; },
    (v) => { v.warm.extra = 1; },
  ], (value) => validateObservation(value, row, false));
  rejected(instrumented, [
    (v) => { v.cold.calls = null; }, (v) => { v.warm.peak_bytes_over_start = null; },
    (v) => { v.cold.calls = -1; }, (v) => { v.warm.calls = Number.MAX_SAFE_INTEGER + 1; },
    (v) => { v.allocator = "system"; },
  ], (value) => validateObservation(value, row, true));
});

void test("all declared capture routes and allocator modes carry valid independent witnesses", () => {
  for (const row of caseTable().cases)
    for (const instrumented of [false, true]) assert.doesNotThrow(() => validateCapture(capture(row, instrumented), row, instrumented), row.id);
});

void test("positive roots and actual default/native/lowered/legacy consumers cannot disappear", () => {
  for (const row of [choose("default", "jsx"), choose("mixed", "jsx"), choose("mixed", "prepared-tsrx")]) {
    const value = capture(row);
    const failures = [
      (v) => { v.route.parser_clean = false; },
      (v) => { v.cold.total += 1; },
      (v) => { v.repeat.warning_count += 1; },
    ];
    if (row.lane === "jsx") failures.push((v) => { v.route.admitted_roots -= 1; v.route.refused_roots += 1; });
    else failures.push((v) => { v.route.regions -= 1; });
    if (row.registry === "default") failures.push((v) => { v.cold.alt_text = v.repeat.alt_text = 0; });
    else {
      failures.push((v) => { v.cold.ir = v.repeat.ir = 0; });
      failures.push((v) => { v.cold.lowered = v.repeat.lowered = 0; });
      if (row.lane === "jsx") failures.push((v) => { v.cold.legacy = v.repeat.legacy = 0; });
    }
    rejected(value, failures, (changed) => validateCapture(changed, row, false));
  }
});

void test("capture witnesses retain exact per-root counts and early-path states", () => {
  const mixed = choose("mixed", "jsx"), plain = choose("default", "tsrx"), prepared = choose("mixed", "prepared-tsrx");
  const missing = capture(mixed); missing.cold.ir = missing.repeat.ir = 1;
  assert.throws(() => validateCapture(missing, mixed, false), "partial native traversal must not count as complete");
  const duplicate = capture(prepared); duplicate.cold.legacy = duplicate.repeat.legacy = 1;
  assert.throws(() => validateCapture(duplicate, prepared, false), "TSRX must not claim a legacy callback the API excludes");
  const omitted = capture(plain); omitted.cold.alt_text = omitted.repeat.alt_text = 1;
  assert.throws(() => validateCapture(omitted, plain, false), "one emitted default diagnostic cannot certify16 regions");
  const zero = choose("mixed", "jsx", "zero", 0), zeroReply = capture(zero);
  zeroReply.cold.total = zeroReply.repeat.total = zeroReply.cold.warning_count = zeroReply.repeat.warning_count = 1;
  assert.throws(() => validateCapture(zeroReply, zero, false), "zero path cannot emit a hidden packet");
  const syntax = choose("mixed", "prepared-tsrx", "syntax", 0), syntaxReply = capture(syntax);
  syntaxReply.route.tsrx_state = "ready";
  assert.throws(() => validateCapture(syntaxReply, syntax, false));
  const refused = choose("mixed", "tsrx", "refused-region", 1), refusedReply = capture(refused);
  refusedReply.cold.error_count = refusedReply.repeat.error_count = 0;
  refusedReply.cold.warning_count = refusedReply.repeat.warning_count = 1;
  assert.throws(() => validateCapture(refusedReply, refused, false));
});

void test("Cargo custody requires the one fresh executable from exact source, feature set and optimized profile", () => {
  const records = cargoRecords();
  assert.equal(selectExecutable(records, source, target), records[0]);
  rejected(records, [
    (v) => { v[1].success = false; }, (v) => { v[0].fresh = true; },
    (v) => { v[0].manifest_path = "/work/base/crates/vize_patina/Cargo.toml"; },
    (v) => { v[0].target.src_path = `${source}/crates/vize_patina/examples/other.rs`; },
    (v) => { v[0].package_id = "path+file:///work/base/crates/vize_patina#0.474.0"; },
    (v) => { v[0].executable = "/work/old-target/ci-opt/examples/markup_reuse_observer"; },
    (v) => { v[0].executable = `${target}/debug/examples/markup_reuse_observer`; },
    (v) => { v[0].target.kind = ["bin"]; },
    (v) => { v[0].features = []; }, (v) => { v[0].features.push("default"); },
    (v) => { v[0].profile.opt_level = "2"; }, (v) => { v[0].profile.test = true; },
    (v) => { v[0].profile.debug_assertions = true; }, (v) => { v[0].profile.overflow_checks = true; },
    (v) => v.push(clone(v[0])),
  ], (value) => selectExecutable(value, source, target));
});

void test("Cargo custody rejects lexical traversal and contradictory final build records", () => {
  const traversal = cargoRecords(); traversal[0].executable = `${target}/ci-opt/../debug/other`;
  assert.throws(() => selectExecutable(traversal, source, target));
  const failed = cargoRecords(); failed.push({ reason: "build-finished", success: false });
  assert.throws(() => selectExecutable(failed, source, target));
});

void test("replies contain one complete JSON record without hidden extra output", () => {
  assert.deepEqual(parseReply('{"schema":1}\n'), { schema: 1 });
  assert.deepEqual(parseReply('{"schema":1}\r\n'), { schema: 1 });
  for (const value of ["", "not JSON", '{}\n{}\n', 'log\n{}\n', '{} ignored', '{"schema":', '\n{}\n', '{}\n\n']) assert.throws(() => parseReply(value));
});

void test("isolated memory replies identify the normal allocator and all16 complete calls", () => {
  const row = choose("mixed", "tsx");
  const reply = { ...common("memory", row), iterations: 16, diagnostic_checksum: 48 };
  assert.doesNotThrow(() => validateMemory(reply, row));
  rejected(reply, [
    (v) => { v.iterations = 15; }, (v) => { v.instrumented = true; },
    (v) => { v.allocator = "counting-mimalloc"; }, (v) => { v.diagnostic_checksum = -1; },
    (v) => { v.case_id = "unknown"; }, (v) => { v.calls = 0; },
  ], (value) => validateMemory(value, row));
});

void test("GNU time memory requires exactly one successful exit and one positive kernel RSS", () => {
  const valid = "\tMaximum resident set size (kbytes): 12345\n\tExit status: 0\n";
  assert.equal(parsePeakRss(valid), 12345 * 1024);
  for (const value of [
    valid.replace("Exit status: 0", "Exit status: 1"), valid.replace("\tExit status: 0\n", ""),
    valid + "\tExit status: 0\n", valid + "\tMaximum resident set size (kbytes): 3\n",
    valid.replace("12345", "0"), valid.replace("12345", "-1"), valid.replace("12345", "1.5"),
    valid.replace("12345", String(Number.MAX_SAFE_INTEGER + 1)),
    valid.replace("Exit status: 0", "Exit status: 0.5"),
    valid.replace("Exit status: 0", "Exit status: 0 garbage"),
  ]) assert.throws(() => parsePeakRss(value));
});

void test("GNU time rejects conflicting exits and byte totals outside exact integer representation", () => {
  const valid = "\tMaximum resident set size (kbytes): 12345\n\tExit status: 0\n";
  assert.throws(() => parsePeakRss(valid + "\tExit status: 1\n"));
  assert.throws(() => parsePeakRss(valid.replace("12345", String(Number.MAX_SAFE_INTEGER))));
});

void test("paired estimator preserves all supplied samples and orders numeric values", () => {
  assert.equal(median([100, 2, 3]), 3);
  assert.equal(median([1, 9, 3, 7]), 5);
  const raw = [100, 2, 3]; median(raw); assert.deepEqual(raw, [100, 2, 3]);
  assert.throws(() => median([]));
});
