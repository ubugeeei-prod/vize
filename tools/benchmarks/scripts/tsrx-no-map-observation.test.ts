import assert from "node:assert/strict";
import { test } from "node:test";
import {
  admitted,
  compareAllocations,
  compilerCommand,
  sampleNanos,
  type Allocation,
} from "./tsrx-no-map-observation.ts";

function rows(eraseTypes = false): Allocation[] {
  return ["cold", "warm"].flatMap((phase) =>
    admitted.map((name) => ({
      name,
      phase,
      eraseTypes,
      calls: 100,
      requestedBytes: 8000,
      incrementalPeakBytes: 4000,
    })),
  );
}

void test("NoMap allocation comparison rejects missing coverage and preserves every regression", () => {
  const base = rows();
  assert.equal(compareAllocations(base, rows()).regressed, false);
  assert.equal(compareAllocations(rows(true), rows(true), true).regressed, false);
  assert.throws(() => compareAllocations(rows(true), rows(true)), /strictly equal/);
  for (const field of ["calls", "requestedBytes", "incrementalPeakBytes"] as const) {
    const head = rows();
    head[17]![field]++;
    assert.equal(compareAllocations(base, head).regressed, true, field);
    head[17]![field] = 0;
    assert.throws(() => compareAllocations(base, head), /missing head/);
  }
  assert.throws(() => compareAllocations(base, rows().slice(1)));
  const duplicate = rows();
  duplicate[1] = duplicate[0]!;
  assert.throws(() => compareAllocations(base, duplicate));
});

void test("a timing result requires the actual complete verified work packet", () => {
  const sample = {
    mode: "warm",
    eraseTypes: false,
    modules: 30,
    iterations: 8,
    bytes: 8000,
    nanos: 24000,
  };
  assert.equal(sampleNanos(sample, "warm", 1000), 3000);
  for (const changed of [
    { ...sample, bytes: 7999 },
    { ...sample, iterations: 7 },
    { ...sample, modules: 29 },
    { ...sample, nanos: 0 },
    { ...sample, eraseTypes: true },
  ])
    assert.throws(() => sampleNanos(changed, "warm", 1000));
  assert.equal(sampleNanos({ ...sample, eraseTypes: true }, "warm", 1000, true), 3000);
});

void test("actual rustc receipts retain the optimized profile and separate allocation code", () => {
  const line =
    "Running `/toolchain/bin/rustc --crate-name tsrx_no_map_observer examples/tsrx_no_map_observer/main.rs -C opt-level=3 -C lto=thin -C codegen-units=16`";
  assert.equal(compilerCommand(line, false), line);
  assert.equal(
    compilerCommand(line.replace("16`", "16 --cfg=tsrx_observe_alloc`"), true).includes("--cfg="),
    true,
  );
  for (const flag of ["-C opt-level=3", "-C lto=thin", "-C codegen-units=16"])
    assert.throws(() => compilerCommand(line.replace(flag, ""), false));
  assert.throws(() => compilerCommand(line, true));
  assert.throws(() => compilerCommand("Fresh vize_l4", false));
});
