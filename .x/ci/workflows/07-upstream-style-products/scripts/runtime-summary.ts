import assert from "node:assert/strict";
import { decode, type Json } from "./literal-style-io.ts";

/** Rustdoc identities use the opening fence line, not its first Rust statement. */
export function assertDocSourceNames(source: Buffer, names: readonly string[]): void {
  const lines = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
    .decode(source)
    .split("\n");
  assert.equal(names.length, 4);
  assert.equal(new Set(names).size, 4);
  const items: string[] = [];
  for (const name of names) {
    const match =
      /^crates\/vize\/src\/upstream_style\.rs - upstream_style::(evaluate|EvaluatedStyle) \(line ([1-9][0-9]*)\)( - compile fail)?$/.exec(
        name,
      );
    assert(match !== null, "exact public Rustdoc source identity");
    const item = match.at(1);
    assert(item !== undefined);
    const line = Number(match.at(2));
    assert(Number.isSafeInteger(line) && line > 0);
    const compileFail = match.at(3) !== undefined;
    assert.equal(compileFail, item === "EvaluatedStyle");
    assert.equal(
      lines.at(line - 1),
      compileFail ? "/// ```compile_fail" : "/// ```",
      "owning source Rustdoc fence line",
    );
    items.push(item);
  }
  assert.deepEqual(
    items.sort(),
    ["EvaluatedStyle", "EvaluatedStyle", "evaluate", "evaluate"].sort(),
  );
}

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
  assert.deepEqual(names.sort(), [...expectedNames].sort(), "every exact selected runtime name");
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

export function docSummary(bytes: Buffer, expectedNames: readonly string[]): Json {
  const output = decode(bytes);
  const summaries = [
    ...output.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;/gm,
    ),
  ];
  assert.equal(
    summaries.length,
    2,
    "two actual Rustdoc groups: public positives and privacy compile-fails",
  );
  assert.equal(output.split("\n").filter((line) => line.startsWith("test result:")).length, 2);
  const groups = summaries.map((summary) => {
    assert.equal(Number(summary.at(1)), 2);
    for (const at of [2, 3, 4]) assert.equal(Number(summary.at(at)), 0);
    const filtered = Number(summary.at(5));
    assert(Number.isSafeInteger(filtered) && filtered >= 0);
    return { passed: 2, failed: 0, ignored: 0, measured: 0, unrelatedFilteredUncredited: filtered };
  });
  const names = [...output.matchAll(/^test (.+) \.\.\. ok$/gm)].map((match) => {
    const name = match.at(1);
    assert(name !== undefined);
    return name;
  });
  assert.deepEqual(
    names.sort(),
    [...expectedNames].sort(),
    "all two public positives and two named compile-fails",
  );
  assert.equal(
    output
      .split("\n")
      .filter((line) => line.startsWith("test ") && !line.startsWith("test result:")).length,
    4,
  );
  assert.equal(names.filter((name) => name.endsWith(" - compile fail")).length, 2);
  return {
    publicPositivePasses: 2,
    namedCompileFailPasses: 2,
    ignored: 0,
    exactNames: names,
    groups,
  };
}
