import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertFileIdentity,
  frozenSource,
  identifyFile,
  nativeCounters,
  normalizedReport,
  parseDarwinTime,
} from "./invariants.ts";

const packet = {
  diagnostics: [],
  number_of_files: 1000,
  number_of_rules: 98,
  threads_count: 1,
  start_time: 2.644519333,
};
const counter = {
  pid: 123,
  calls: 1000,
  files: 1000,
  rules: ['["a11y/alt-text","vue/no-multi-spaces"]'],
};

test("resource packets retain exact Darwin byte units and refuse missing or duplicate observations", () => {
  const time = "  1.93 real 1.83 user 0.18 sys\n 130662400 maximum resident set size\n";
  assert.deepEqual(parseDarwinTime(time), {
    wallSeconds: 1.93,
    userSeconds: 1.83,
    systemSeconds: 0.18,
    cpuSeconds: 2.0100000000000002,
    maxRssBytes: 130662400,
  });
  for (const invalid of [
    "",
    time + time,
    time.replace("130662400", "0"),
    time.replace("1.93", "NaN"),
    time.replace("0.18", "-0.18"),
  ]) {
    assert.throws(() => parseDarwinTime(invalid));
  }
});

test("full report comparison excludes elapsed only and catches lost/changed public fields", () => {
  const expected = normalizedReport(JSON.stringify(packet));
  assert.deepEqual(normalizedReport(JSON.stringify({ ...packet, start_time: 10 })), expected);
  assert.throws(() =>
    assert.deepEqual(normalizedReport(JSON.stringify({ ...packet, help: "invented" })), expected),
  );
  for (const changed of [
    { ...packet, number_of_files: 999 },
    { ...packet, number_of_rules: 97 },
    { ...packet, threads_count: 2 },
    { ...packet, diagnostics: [{ severity: "warning", message: "unexpected" }] },
    { ...packet, start_time: "2" },
    { diagnostics: [], number_of_files: 1000, number_of_rules: 98, threads_count: 1 },
  ])
    assert.throws(() => normalizedReport(JSON.stringify(changed)));
});

test("native work counters refuse duplicate workers, missing files, changed rules and hidden work", () => {
  const inactive = { pid: 124, calls: 0, files: 0, rules: [] };
  assert.equal(
    nativeCounters(`${JSON.stringify(counter)}\n${JSON.stringify(inactive)}\n`).length,
    2,
  );
  for (const rows of [
    [counter, counter],
    [counter, { ...counter, pid: 125 }],
    [{ ...counter, files: 999 }],
    [{ ...counter, calls: 999 }],
    [{ ...counter, rules: ['["a11y/alt-text"]'] }],
    [counter, { ...inactive, files: 1 }],
    [counter, { ...inactive, unexpected: true }],
  ])
    assert.throws(() => nativeCounters(rows.map((row) => JSON.stringify(row)).join("\n")));
});

test("the corpus is the original frozen source and changed authority bytes refuse", () => {
  assert.equal(Buffer.byteLength(frozenSource()), 1613);
  const directory = mkdtempSync(join(tmpdir(), "vize-oxlint-authority-test-"));
  try {
    const filename = join(directory, "authority.json");
    writeFileSync(filename, "first");
    const identity = identifyFile(filename);
    assertFileIdentity(identity);
    writeFileSync(filename, "other");
    assert.throws(() => assertFileIdentity(identity));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
