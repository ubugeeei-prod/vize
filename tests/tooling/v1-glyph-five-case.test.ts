import assert from "node:assert/strict";
import { test } from "node:test";
import {
  glyphExamples,
  observeGlyph,
  verifyGlyph,
} from "../../tools/support/compat/v1/glyph-five-case.ts";
import { glyphBundles } from "../../tools/support/compat/v1/glyph-five-case-receipts.ts";
import type { GlyphCapture } from "../../tools/support/compat/v1/glyph-five-case-worker.ts";

const context = {
  platform: "linux",
  architecture: "x64",
  sourceKind: "sfc-js",
  candidate: "a".repeat(40),
  run: 81,
  runAttempt: 1,
  job: "compiler",
  fixtureSha256: "b".repeat(64),
  dependencySha256: "c".repeat(64),
  binarySha256: "d".repeat(64),
  buildToken: "e".repeat(32),
  runtimeNode: "v24.14.0",
} as const;
const binary = "/checkout/npm/native/vize-vitrine.linux-x64-gnu.node";
function attempt(): GlyphCapture {
  return {
    node: context.runtimeNode,
    os: "linux",
    architecture: "x64",
    glibc: "2.39",
    binary,
    sha256: context.binarySha256,
    token: context.buildToken,
    rows: glyphExamples().map(({ kind: _kind, expected: results, ...input }) => ({
      ...input,
      results,
    })),
  };
}

void test("Glyph proves five distinct cases for both extensions and both Vue parsers", () => {
  const receipts = glyphBundles(context, binary, [attempt(), attempt()]).flatMap((b) => b.receipts);
  assert.equal(new Set(receipts.map((r) => r.selectorId)).size, 20);
  assert.equal(new Set(receipts.map((r) => r.combinationId)).size, 4);
  for (const row of receipts) assert.deepEqual(row.sourcePacket, row.candidatePacket);
  const examples = glyphExamples();
  assert.equal(examples.length, 60);
  for (const repair of examples.filter((e) => e.kind === "repair")) {
    assert.ok(repair.edit);
    const first = examples.find(
      (e) => e.id === repair.id.replace("/repair", "/positive") && e.filename === repair.filename,
    )!;
    assert.deepEqual(repair.expected, first.expected);
    assert.equal(repair.text, first.text);
  }
  examples.find((e) => e.kind === "repair")!.edit!.start++;
  assert.throws(() => observeGlyph(examples, (code) => ({ code, changed: false })), /exact edit/);
});

void test("Glyph rejects an unobserved attempt, foreign image or runtime and reordered or stale results", () => {
  assert.throws(() => glyphBundles(context, binary, [attempt()]));
  const changes: Array<(a: GlyphCapture) => void> = [
    (a) => {
      a.token = null;
    },
    (a) => {
      a.binary += ".foreign";
    },
    (a) => {
      a.sha256 = "0".repeat(64);
    },
    (a) => {
      a.node = "v22.0.0";
    },
    (a) => {
      a.glibc = null;
    },
    (a) => {
      a.architecture = "arm64";
    },
    (a) => {
      a.rows.pop();
    },
    (a) => {
      a.rows.reverse();
    },
    (a) => {
      a.rows[1]!.results = [];
    },
    (a) => {
      a.rows[4]!.results = a.rows[3]!.results;
    },
    (a) => {
      a.rows[0]!.results.pop();
    },
    (a) => {
      a.rows[0]!.results = a.rows[30]!.results;
    },
  ];
  for (const change of changes) {
    const second = attempt();
    change(second);
    assert.throws(() => glyphBundles(context, binary, [attempt(), second]));
  }
  const rows = attempt().rows;
  rows[0]!.results = [];
  assert.throws(() => verifyGlyph(rows));
});
