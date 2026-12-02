import assert from "node:assert/strict";
import { decode, type Json } from "./literal-style-io.ts";

export function selectedSummary(bytes: Buffer, expectedNames: readonly string[]): Json {
  const output = decode(bytes);
  const summaries = [
    ...output.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;/gm,
    ),
  ];
  assert.equal(summaries.length, 1, "one complete selected-test summary");
  assert.equal(output.split("\n").filter((line) => line.startsWith("test result:")).length, 1);
  const summary = summaries.at(0);
  assert(summary !== undefined);
  assert.equal(Number(summary.at(1)), expectedNames.length);
  for (const index of [2, 3, 4]) assert.equal(Number(summary.at(index)), 0);
  const names = [...output.matchAll(/^test (.+) \.\.\. ok$/gm)].map((match) => {
    const name = match.at(1);
    assert(name !== undefined);
    return name;
  });
  assert.deepEqual(
    names.sort(),
    [...expectedNames].sort(),
    "every exact selected name, including binding law",
  );
  const testLines = output
    .split("\n")
    .filter((line) => line.startsWith("test ") && !line.startsWith("test result:"));
  assert.equal(testLines.length, expectedNames.length, "no ignored or failed selected tests");
  const filtered = Number(summary.at(5));
  assert(Number.isSafeInteger(filtered) && filtered >= 0);
  return {
    passed: expectedNames.length,
    failed: 0,
    ignored: 0,
    measured: 0,
    exactNames: names,
    unrelatedFilteredUncredited: filtered,
  };
}
