import assert from "node:assert/strict";
import {
  V1_EXACT_CANDIDATE_BUNDLE_SCHEMA,
  V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
  validateV1ExactCandidateReceiptBundle,
  type V1ExactCandidateReceiptBundle,
} from "./exact-candidate.ts";
import { admitV1FiveCaseReceipts, type V1FiveCaseReceiptBundle } from "./five-case-receipts.ts";
import { expectedCompilerFailure } from "./compiler-five-case-plan.ts";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import type { buildV1SupportMatrix } from "./support-matrix.ts";

type Family = { context: CompilerReceiptContext; bundles: V1FiveCaseReceiptBundle[] };

/** One source image, all selectors for one renderer, in one producer job and attempt. */
export function compilerHostReceipts(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  families: readonly Family[],
): V1ExactCandidateReceiptBundle {
  const first = families[0]?.context;
  assert.ok(first, "missing compiler observations");
  const version = families[0]?.bundles.flatMap((bundle) => bundle.receipts)[0]?.runtime.version;
  assert.ok(
    first.runtimeBun
      ? version === "1.3.14" && first.runtimeBun === version
      : version === "22" || version === "24",
    "unsupported compiler runtime",
  );
  const backend = first.backend;
  assert.ok(backend === "vdom" || backend === "vapor", "missing host renderer");
  if (backend === "vapor") assert.equal(first.runtimeBun, undefined, "Vapor host requires Node");
  const platform = compilerPlatform(first);
  const { target, architecture } = platform;
  const runtime = { name: first.runtimeBun ? "bun" : "node", version, target };
  const rows = matrix.requiredRows.filter(
    (row) =>
      row.product === "native-compiler" &&
      row.backend === backend &&
      row.vue === (backend === "vapor" ? "3.6+-vapor" : "3.x") &&
      row.host === runtime.target &&
      row.runtime === runtime.name &&
      row.runtimeVersion === runtime.version,
  );
  assert.equal(rows.length, 1, "unique declared host");
  const row = rows[0]!;
  const selectors = matrix.caseSelectors.filter(
    (s) => s.product === row.product && s.backend === row.backend && s.vue === row.vue,
  );
  const expected = new Map(selectors.map((s) => [s.id, s]));
  const all = families.flatMap(({ bundles }) => bundles);
  const admitted = admitV1FiveCaseReceipts(
    matrix,
    {
      sourceSha: first.candidate,
      candidateSha: first.candidate,
      mode: "release",
    },
    all,
  );
  assert.equal(
    admitted.counts.admittedCaseSelectors,
    expected.size,
    "incomplete compiler coverage",
  );
  const result: V1ExactCandidateReceiptBundle = {
    schema: V1_EXACT_CANDIDATE_BUNDLE_SCHEMA,
    receipts: [],
  };
  for (const { context, bundles } of families) {
    assert.equal(context.backend, backend, "mixed compiler renderers");
    assert.equal(context.architecture ?? "x64", architecture, "mixed compiler architectures");
    assert.equal(context.platform ?? "linux", platform.os, "mixed compiler platforms");
    assert.equal(compilerPlatform(context).libc, platform.libc, "mixed compiler libc");
    assert.equal(context.runtimeNode, first.runtimeNode, "mixed Node versions");
    assert.equal(context.runtimeBun, first.runtimeBun, "mixed Bun versions");
    if (context.runtimeNode && !context.runtimeBun)
      assert.ok(context.runtimeNode.startsWith("v" + version + "."));
    assert.equal(context.candidate, first.candidate);
    assert.equal(context.buildToken, first.buildToken, "mixed compiler build tokens");
    assert.equal(context.binarySha256, first.binarySha256, "mixed compiler images");
    assert.equal(context.job, first.job);
    assert.equal(context.run, first.run);
    assert.equal(context.runAttempt, first.runAttempt);
    for (const receipt of bundles.flatMap((bundle) => bundle.receipts)) {
      const selector = expected.get(receipt.selectorId);
      assert.ok(selector, "unexpected or duplicate compiler selector");
      expected.delete(selector.id);
      assert.equal(selector.sourceKind, context.sourceKind);
      assert.equal(receipt.outcome, "passed");
      assert.equal(receipt.job, first.job);
      assert.equal(receipt.runId, first.run);
      assert.equal(receipt.runAttempt, first.runAttempt);
      assert.equal(receipt.sourceBinarySha256, first.binarySha256);
      assert.equal(receipt.candidateBinarySha256, first.binarySha256);
      assert.equal(receipt.fixtureSha256, context.fixtureSha256);
      assert.equal(receipt.dependencySha256, context.dependencySha256);
      assert.deepEqual(receipt.sourcePacket, receipt.candidatePacket);
      assert.deepEqual(receipt.runtime, {
        ...runtime,
        ...platform,
        vue: row.vue,
      });
      result.receipts.push({
        schema: V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
        id: "native-host:" + receipt.id + ":" + receipt.receiptSha256,
        classification: expectedCompilerFailure(receipt.case)
          ? "automated-negative"
          : "automated-positive",
        row: row.id,
        outcome: "passed",
        qualificationSet: null,
        environment: null,
        source: first.candidate,
        run: first.run,
        runAttempt: first.runAttempt,
        job: first.job,
        fixtureSha256: receipt.fixtureSha256,
        dependencySha256: receipt.dependencySha256,
        binarySha256: first.binarySha256,
        runtime,
        manualReason: null,
      });
    }
  }
  assert.equal(expected.size, 0, "missing compiler selector");
  validateV1ExactCandidateReceiptBundle(matrix, result, first);
  return result;
}
