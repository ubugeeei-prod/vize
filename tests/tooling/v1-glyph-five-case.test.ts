import assert from "node:assert/strict";
import { test } from "node:test";
import { glyphHostReceipts } from "../../tools/support/compat/v1/native-product-host.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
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

void test("Glyph binds every Vue line and selector to the observed host without granting package manager credit", () => {
  const matrix = buildV1SupportMatrix();
  for (const platform of ["linux", "darwin", "win32"] as const)
    for (const architecture of ["x64", "arm64"] as const)
      for (const runtime of ["v22.23.2", "v24.21.0", "bun"]) {
        const bun = runtime === "bun";
        const host = {
          ...context,
          backend: "vdom" as const,
          platform,
          architecture,
          runtimeNode: bun ? undefined : runtime,
          runtimeBun: bun ? "1.3.14" : undefined,
        };
        const run = {
          ...attempt(),
          node: bun ? "v24.3.0" : runtime,
          ...(bun ? { bun: "1.3.14" } : {}),
          os: platform,
          architecture,
          glibc: platform === "linux" ? "2.39" : null,
        };
        const bundles = glyphBundles(host, binary, [run, structuredClone(run)]);
        const rows = glyphHostReceipts(matrix, host, bundles);
        assert.equal(rows.length, 20);
        assert.equal(new Set(rows.map((r) => r.row)).size, 2);
        assert.equal(rows.filter((r) => r.classification === "automated-negative").length, 4);
        assert.ok(
          rows.every(
            (r) => r.qualificationSet === null && r.runtime.name === (bun ? "bun" : "node"),
          ),
        );
        assert.throws(() => glyphHostReceipts(matrix, { ...host, runAttempt: 2 }, bundles));
        assert.throws(() => glyphHostReceipts(matrix, host, bundles.slice(1)));
        assert.throws(() => glyphBundles(host, binary, [run, { ...run, bun: "1.3.13" }]));
      }
});

void test("Glyph requires matching musl evidence and rejects an unsupported Node version", () => {
  const matrix = buildV1SupportMatrix();
  for (const [architecture, cpu] of [
    ["arm64", "aarch64"],
    ["x64", "x86_64"],
  ] as const) {
    const host = { ...context, architecture, backend: "vdom" as const, libc: "musl" as const };
    const image = "/checkout/npm/native/vize-vitrine.linux-" + architecture + "-musl.node";
    const capture = {
      ...attempt(),
      architecture,
      binary: image,
      glibc: null,
      muslLoader: "/lib/ld-musl-" + cpu + ".so.1",
    };
    const make = () => [capture, structuredClone(capture)];
    const bundles = glyphBundles(host, image, make());
    const rows = glyphHostReceipts(matrix, host, bundles);
    assert.equal(rows.length, 20);
    assert.ok(rows.every((r) => r.row?.endsWith("/node-24/" + cpu + "-unknown-linux-musl")));
    assert.throws(() => glyphBundles({ ...host, runtimeNode: "v22.22.0" }, image, make()));
    assert.throws(() =>
      glyphBundles(host, image, [capture, { ...capture, muslLoader: "/lib/ld-musl-foreign.so.1" }]),
    );
  }
});
