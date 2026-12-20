import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildV1SupportMatrix } from "./support-matrix.ts";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import type { GlyphCapture } from "./glyph-five-case-worker.ts";
import { glyphExamples, verifyGlyph, type GlyphRows } from "./glyph-five-case.ts";
import {
  buildV1FiveCaseShardPlan,
  digestV1FiveCaseValue as digest,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  validateV1FiveCaseReceiptBundles,
} from "./five-case-receipts.ts";

function glyphPacket(all: GlyphRows, id: string) {
  const rows = all.filter((row) => row.id === id);
  assert.equal(rows.length, 3);
  return {
    diagnosticsSha256: digest(
      rows.map((row) => row.results.map((result) => ("error" in result ? result.error : null))),
    ),
    authoredRangesSha256: digest(
      rows.map(({ filename, text }) => ({ filename, text, start: 0, end: text.length })),
    ),
    editsSha256: digest(
      rows.map(({ edit, results }) => ({
        edit,
        replacements: results.map((result) =>
          "code" in result && result.changed ? result.code : null,
        ),
      })),
    ),
    generatedOutputSha256: digest(rows.map((row) => row.results)),
    orderingSha256: digest(
      rows.map(({ id, filename, vueVersion }) => ({ id, filename, vueVersion })),
    ),
    exitBehaviorSha256: digest({
      status: 0,
      calls: rows.map((row) =>
        row.results.map((result) => ("error" in result ? "throw" : "return")),
      ),
    }),
  };
}

export function glyphBundles(
  context: CompilerReceiptContext,
  binary: string,
  attempts: GlyphCapture[],
) {
  assert.equal(attempts.length, 2);
  const platform = compilerPlatform(context);
  const version = context.runtimeBun ?? context.runtimeNode?.slice(1).split(".")[0];
  assert.ok(version, "missing observed host runtime");
  assert.ok(context.runtimeBun ? version === "1.3.14" : version === "22" || version === "24");
  assert.match(context.buildToken, /^[0-9a-f]{32}$/u);
  for (const capture of attempts) {
    assert.equal(capture.bun, context.runtimeBun);
    assert.equal(capture.node, context.runtimeBun ? "v24.3.0" : context.runtimeNode);
    assert.match(capture.node, /^v(?:22|24)\./u);
    assert.equal(capture.os, platform.os);
    assert.equal(capture.architecture, platform.architecture);
    if (platform.os === "linux") assert.ok(capture.glibc);
    else assert.equal(capture.glibc, null);
    assert.equal(capture.binary, binary);
    assert.equal(capture.sha256, context.binarySha256);
    assert.equal(capture.token, context.buildToken);
    verifyGlyph(capture.rows);
  }
  assert.deepEqual(attempts[0], attempts[1]);
  const matrix = buildV1SupportMatrix();
  const selectors = matrix.caseSelectors.filter((row) => row.product === "formatter");
  assert.equal(selectors.length, 20);
  const fixtureSha256 = digest(glyphExamples());
  const identity = {
    mode: "release" as const,
    sourceSha: context.candidate,
    candidateSha: context.candidate,
    runId: context.run,
    runAttempt: context.runAttempt,
  };
  const plan = buildV1FiveCaseShardPlan(matrix, "release", 8);
  const bundles = plan.shards.flatMap((shard) => {
    const owner = { ...identity, shardIndex: shard.index, shardTotal: shard.total };
    const receipts = selectors
      .filter((row) => shard.selectorIds.includes(row.id))
      .map((selector) => {
        const runtime = {
          name: context.runtimeBun ? "bun" : "node",
          version,
          ...platform,
          vue: selector.vue,
        };
        return sealV1FiveCaseReceipt({
          ...owner,
          schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
          id: "formatter:" + selector.id,
          selectorId: selector.id,
          selectorSha256: selector.selectorSha256,
          combinationId: selector.combinationId,
          case: selector.case,
          job: context.job,
          outcome: "passed",
          reason: null,
          fixtureSha256,
          dependencySha256: context.dependencySha256,
          runtime,
          runtimeSha256: digest(runtime),
          sourceBinarySha256: attempts[0]!.sha256,
          candidateBinarySha256: attempts[1]!.sha256,
          sourcePacket: glyphPacket(attempts[0]!.rows, selector.id),
          candidatePacket: glyphPacket(attempts[1]!.rows, selector.id),
        });
      });
    return receipts.length
      ? [
          sealV1FiveCaseReceiptBundle({
            ...owner,
            schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
            id: "formatter:shard-" + shard.index,
            receipts,
          }),
        ]
      : [];
  });
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  return bundles;
}

export function produceGlyph(
  context: CompilerReceiptContext,
  binary: string,
  raw: string,
  bundles: string,
  executable: string,
) {
  const worker = fileURLToPath(new URL("./glyph-five-case-worker.ts", import.meta.url));
  const runs = ["source", "candidate"].map((lane) => {
    const cwd = path.join(raw, "glyph-" + lane);
    mkdirSync(cwd);
    const { status, signal, error, stdout, stderr } = spawnSync(executable, [worker, binary], {
      cwd,
      encoding: "utf8",
      timeout: 120_000,
    });
    const result = { status, signal, error: error?.message ?? null, stdout, stderr };
    writeFileSync(path.join(cwd, "process.json"), JSON.stringify(result, null, 2));
    return { cwd, result };
  });
  const attempts = runs.map(({ cwd, result }) => {
    assert.deepEqual(result, { status: 0, signal: null, error: null, stdout: "", stderr: "" });
    return JSON.parse(readFileSync(path.join(cwd, "glyph.json"), "utf8")) as GlyphCapture;
  });
  const verified = glyphBundles(context, binary, attempts);
  for (const bundle of verified) {
    writeFileSync(
      path.join(bundles, "formatter-" + bundle.shardIndex + ".json"),
      JSON.stringify(bundle, null, 2),
      { flag: "wx" },
    );
  }
  console.log(
    "Verified 20 Glyph selectors across real symlink, CRLF and Unicode paths in two independent processes",
  );
  return verified;
}
