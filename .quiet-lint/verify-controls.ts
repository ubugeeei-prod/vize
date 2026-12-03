/** Exact positive control discovery; a green empty/skipped suite cannot admit a build. */
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
export const expectedNames = [
  "frozen31 blocks admit exactly114 unique calls with balanced role order",
  "A1/A2 byte identity refuses before product admission while B may differ",
  "controlled source pins and allocator timestamp bind actual221 rather than oldec",
  "complete output normalization removes only the one final duration and preserves ANSI",
  "median and conservative31-rank interval retain ties and exact endpoints",
  "frozen bounds are inclusive and a supported slowdown never borrows the5percent ceiling",
  "rational thresholds refuse a value strictly above1.05 even at floating precision edges",
  "statistical rank coverage is exact marginal >=95 with no joint guarantee",
  "old full-output authority retains all14 original payload identities",
  "only the exact read-only clock prefix may precede unchanged canonical staging",
  "every PR gets an independent read-only observation without a performance budget gate",
  "adding a privileged trigger, threshold enforcement, or a gate dependency is rejected",
  "source roles, isolated fresh builds, and separate measurement artifacts stay explicit",
  "older authored heads do not need to contain the measurement driver",
  "whole image equality includes positive code/data/unwind evidence",
  "code, data, headers and unnamed gaps cannot become whole-image closure",
  "malformed/truncated ELF and absent positive data/unwind refuse",
  "the explicit image-only entry refuses wrong pins before any workload collection",
  "same lexical target uses distinct still-retained physical epochs",
  "baked allocator date/time must both match the new commit-derived epoch",
  "controlled entry rejects wrong source identity before touching a producer",
  "fresh normal builds support Cargo's own output path and legitimate identical optimized code",
  "advisory regression retains the existing paired estimator without a budget failure",
  "check admission rejects omitted files and diagnostics hidden by Set deduplication",
  "GNU time RSS is bytes and missing or zero evidence stays unavailable",
  "a hung command is unavailable with raw timeout evidence, never a fast sample",
  "the same binary cannot replay a side's state across warmup timing or RSS boundaries",
  "physical temporary roots inside the corpus are refused before Canon can fall back",
  "check lanes without explicit backend publish no timing or memory win",
  "full external-process admission catches invalid witnesses and requires repaired controls",
  "build labels bind actual identity and independently fresh targets",
  "a backend swapped during otherwise successful commands prevents a speed claim",
];
export function verifyTap(text: string): void {
  assert.ok(text.startsWith("TAP version 13\n"));
  assert.equal([...text.matchAll(/^ok [0-9]+ - (.+)$/gmu)].length, 32);
  assert.deepEqual(
    [...text.matchAll(/^ok [0-9]+ - (.+)$/gmu)].map((x) => x[1]).sort(),
    [...expectedNames].sort(),
  );
  for (const [key, n] of Object.entries({
    tests: 32,
    pass: 32,
    fail: 0,
    cancelled: 0,
    skipped: 0,
    todo: 0,
  })) {
    const rows = [...text.matchAll(new RegExp("^# " + key + " ([0-9]+)$", "gmu"))];
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0]![1]), n);
  }
  assert.doesNotMatch(text, /^not ok |# (?:SKIP|TODO)/mu);
}
if (process.argv[1]?.endsWith("verify-controls.ts")) {
  const file = process.argv[2];
  assert.ok(file);
  assert.ok(statSync(file).size <= 1024 * 1024);
  verifyTap(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)));
  console.log("All32 named controls passed without skips.");
}
