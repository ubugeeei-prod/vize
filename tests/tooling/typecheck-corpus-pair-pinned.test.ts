import assert from "node:assert/strict";
import { test } from "node:test";

import {
  pinnedCountLines,
  pinnedCounts,
  pinnedEnv,
} from "../../tools/benchmarks/scripts/typecheck-corpus-pair-pinned.ts";

const stats = (symbols: number, types: number, instantiations: number): [string, string][] => [
  ["Symbols", symbols.toLocaleString("en-US")],
  ["Types", String(types)],
  ["Instantiations", String(instantiations)],
];

test("a pinned run takes its seed from the placement variable", () => {
  assert.deepEqual(pinnedEnv(2), { TSRS_CHECKER_ASSIGNMENT: "random:2" });
});

test("counts parse from the extended diagnostics and a missing one fails", () => {
  const lane = {
    corpus: "demo",
    host: "tsc",
    variant: "vize-base",
    seed: null,
    checkers: 1,
  } as const;
  assert.deepEqual(pinnedCounts(lane, stats(1200, 30, 40)), {
    ...lane,
    symbols: 1200,
    types: 30,
    instantiations: 40,
  });
  assert.throws(() => pinnedCounts(lane, [["Types", "1"]]), /Symbols/u);
});

test("every view pairs base with head and names each count that rose", () => {
  const lane = (variant: "vize-base" | "vize-head", seed: number | null) => ({
    corpus: "demo",
    host: seed === null ? "tsc" : "tsrs-default",
    variant,
    seed,
    checkers: seed === null ? 1 : 4,
  });
  const lines = pinnedCountLines([
    pinnedCounts(lane("vize-base", null), stats(100, 10, 50)),
    pinnedCounts(lane("vize-head", null), stats(100, 9, 50)),
    pinnedCounts(lane("vize-base", 1), stats(200, 20, 80)),
    pinnedCounts(lane("vize-head", 1), stats(202, 20, 79)),
  ]);
  assert.deepEqual(
    lines.filter((line) => line.startsWith("| demo ")),
    [
      "| demo | tsc | 1 checker | 100 | 0 | 10 | −1 | 50 | 0 |",
      "| demo | tsrs-default | 4 checkers, seed 1 | 200 | +2 | 20 | 0 | 80 | −1 |",
    ],
  );
  assert.equal(lines.at(-2), "Head rises: demo tsrs-default 4 checkers, seed 1 symbols.");
  assert.deepEqual(pinnedCountLines([]), []);
});
