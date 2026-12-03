import assert from "node:assert/strict";
import test from "node:test";
import { validateAllocations, validateExactTest, validateLayout } from "./patina-directive-admission.ts";
const layout = { pointer: 8, batch: 904, batchAlign: 8, ranked: 48, rankedAlign: 8 };
test("normal layout source expectation is exact for base and candidate", () => { validateLayout(JSON.stringify(layout), false); validateLayout(JSON.stringify({ ...layout, batch: 912 }), true); for (const bad of [{ ...layout, pointer: 4 }, { ...layout, batch: 912 }, { ...layout, other: 0 }]) assert.throws(() => validateLayout(JSON.stringify(bad), false)); });
const reports = [
  { bench_id: "patina_jsx_markup_one_root", fixture: "synthetic:jsx-one-root-gallery", allocs: 1, alloc_bytes_peak: 128, rss_peak_bytes: 0, harness_version: "fixture" },
  { bench_id: "patina_s2_markup_one_root", fixture: "synthetic:l2-one-root-gallery", allocs: 8, alloc_bytes_peak: 12576, rss_peak_bytes: 0, harness_version: "fixture" },
];
test("original caps stay zero/seven and baseline failure stays one/eight", () => { for (const [i, row] of reports.entries()) { validateAllocations(JSON.stringify(row), row.bench_id, false); validateAllocations(JSON.stringify({ ...row, allocs: i ? 7 : 0 }), row.bench_id, true); assert.throws(() => validateAllocations(JSON.stringify(row), row.bench_id, true)); } });
test("allocation admission refuses missing counters, stale identity and negative memory", () => { const row = reports[0]; assert(row); for (const change of [{ allocs: null }, { allocs: 2 }, { bench_id: "wrong" }, { fixture: "wrong" }, { alloc_bytes_peak: -1 }, { rss_peak_bytes: "0" }]) assert.throws(() => validateAllocations(JSON.stringify({ ...row, ...change }), row.bench_id, false)); });
test("semantic controls require one named executed pass without skip or failure", () => { const name = "module::control", text = `test ${name} ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.00s\n`; validateExactTest(text, name); for (const bad of [text.replace(name, "wrong"), text.replace("1 passed", "0 passed"), text.replace("0 ignored", "1 ignored"), text.replace("0 failed", "1 failed"), text.replace("... ok", "... ignored")]) assert.throws(() => validateExactTest(bad, name)); });
