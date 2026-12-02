import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { frame, compileWhole, executeWhole, semantic } from "./support/vue2-whole-sfc-oracle.ts";

import { observeRuntime, type RuntimeObservation } from "./support/vue2-whole-sfc-observations.ts";

type Case = {
  id: string;
  source: string;
  expected: string;
  width: number;
  indent: number;
  lineEnding: string;
  runtimeCredit: boolean;
  semantic: unknown;
  events: string[];
  calls: unknown[];
  beforeFrame: ReturnType<typeof frame>;
  afterFrame: ReturnType<typeof frame>;
  beforeCompiler: ReturnType<typeof compileWhole>;
  afterCompiler: ReturnType<typeof compileWhole>;
  runtime: ReturnType<typeof executeWhole> | null;
};
const referenceBytes = readFileSync(
  new URL(
    "../../crates/vize_glyph/tests/fixtures/native-vue2-scriptless-sfc-2.7.16.json",
    import.meta.url,
  ),
);
const packet = JSON.parse(referenceBytes.toString("utf8")) as {
  schema: string;
  version: number;
  vueVersion: string;
  nativeCapture: null;
  authoredPrintSha256: string;
  cases: Case[];
};
const referenceBefore = packet.cases.map((row, index) =>
  observeRuntime({
    origin: "reference-before",
    index,
    id: row.id,
    source: row.source,
    runtimeRequested: row.runtimeCredit,
    unavailableReason: null,
  }),
);
const referenceAfter = packet.cases.map((row, index) =>
  observeRuntime({
    origin: "reference-after",
    index,
    id: row.id,
    source: row.expected,
    runtimeRequested: row.runtimeCredit,
    unavailableReason: null,
  }),
);
const assertRuntime = (observation: RuntimeObservation | undefined, row: Case) => {
  assert.ok(observation);
  assert.deepEqual(
    observation.attempts.map((attempt) => attempt.environment),
    ["test", "production"],
  );
  const failures: string[] = [];
  for (const attempt of observation.attempts) {
    try {
      assert.ok(row.runtimeCredit);
      assert.ok(row.runtime);
      assert.equal(attempt.status, "completed", JSON.stringify(attempt));
      assert.ok(attempt.packet);
      assert.deepEqual(
        attempt.packet,
        row.runtime,
        `${row.id} complete primary recursive packet ${attempt.environment}`,
      );
      assert.deepEqual(
        semantic(attempt.packet.vnode),
        row.semantic,
        `${row.id} independent authored whole meaning`,
      );
      assert.deepEqual(
        attempt.packet.events,
        row.events,
        `${row.id} separate lookup/read/invocation order`,
      );
      assert.deepEqual(attempt.packet.calls, row.calls);
    } catch (error) {
      failures.push(`${attempt.environment}: ${String(error)}`);
    }
  }
  assert.deepEqual(
    failures,
    [],
    `${row.id} both actual environments were retained before judgment`,
  );
};

test("independent whole Vue2 SFC frames compiler results and bounded dev/prod meanings are complete", () => {
  assert.equal(packet.schema, "vize.native-vue2-scriptless-sfc-reference");
  assert.equal(packet.version, 1);
  assert.equal(packet.vueVersion, "2.7.16");
  assert.equal(packet.nativeCapture, null);
  assert.equal(
    packet.authoredPrintSha256,
    "4a32485f52077b8b31297f8a277561a9fd024766e594d4d94e1685f498af71f6",
  );
  const authored = {
    schema: packet.schema,
    version: packet.version,
    vueVersion: packet.vueVersion,
    nativeCapture: packet.nativeCapture,
    cases: packet.cases.map((row) => ({
      id: row.id,
      source: row.source,
      expected: row.expected,
      width: row.width,
      indent: row.indent,
      lineEnding: row.lineEnding,
      runtimeCredit: row.runtimeCredit,
      semantic: row.semantic,
      events: row.events,
      calls: row.calls,
    })),
  };
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(authored, null, 2) + "\n")
      .digest("hex"),
    packet.authoredPrintSha256,
    "independently fixed print/meaning rows precede every native capture",
  );
  assert.equal(packet.cases.length, 32);
  assert.equal(new Set(packet.cases.map((row) => row.id)).size, 32);
  assert.equal(packet.cases.filter((row) => row.runtimeCredit).length, 29);
  assert.deepEqual(
    packet.cases.filter((row) => !row.runtimeCredit).map((row) => row.id),
    [
      "empty-primary-control",
      "multiple-root-primary-control",
      "attribute-interpolation-primary-control",
    ],
  );
  for (const [index, row] of packet.cases.entries()) {
    assert.deepEqual(frame(row.source), row.beforeFrame, row.id);
    assert.deepEqual(frame(row.expected), row.afterFrame, row.id);
    assert.deepEqual(compileWhole(row.source), row.beforeCompiler, row.id);
    assert.deepEqual(compileWhole(row.expected), row.afterCompiler, row.id);
    if (row.runtimeCredit) {
      assert.deepEqual(row.beforeCompiler.errors, []);
      assert.deepEqual(row.afterCompiler.errors, []);
      assertRuntime(referenceBefore[index], row);
      assertRuntime(referenceAfter[index], row);
    } else {
      assert.equal(
        row.runtime,
        null,
        "fallback/warning compilation gives no mounted/native ABI credit",
      );
      assert.equal(row.semantic, null);
      assert.deepEqual(row.events, []);
      assert.deepEqual(row.calls, []);
    }
  }
});
