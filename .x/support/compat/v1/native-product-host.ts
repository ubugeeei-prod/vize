import assert from "node:assert/strict";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import {
  V1_EXACT_CANDIDATE_BUNDLE_SCHEMA,
  V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
  validateV1ExactCandidateReceiptBundle,
  type V1ExactCandidateReceiptBundle,
} from "./exact-candidate.ts";
import {
  digestV1FiveCaseValue as digest,
  validateV1FiveCaseReceiptBundles,
  type V1FiveCaseReceiptBundle,
} from "./five-case-receipts.ts";
import { patinaFixture } from "./patina-five-case.ts";
import { glyphExamples } from "./glyph-five-case.ts";
import { mapperProjects } from "./mapper-five-case.ts";
import type { buildV1SupportMatrix } from "./support-matrix.ts";

export function glyphHostReceipts(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  context: CompilerReceiptContext,
  bundles: V1FiveCaseReceiptBundle[],
) {
  return hostReceipts(matrix, context, bundles, "formatter", "glyph", glyphExamples());
}

export function patinaHostReceipts(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  context: CompilerReceiptContext,
  bundles: V1FiveCaseReceiptBundle[],
) {
  return hostReceipts(matrix, context, bundles, "native-linter", "patina", patinaFixture());
}

export function mapperHostReceipts(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  context: CompilerReceiptContext,
  bundles: V1FiveCaseReceiptBundle[],
) {
  return hostReceipts(matrix, context, bundles, "content-mapper", "mapper", mapperProjects());
}

function hostReceipts(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  context: CompilerReceiptContext,
  bundles: V1FiveCaseReceiptBundle[],
  product: "formatter" | "native-linter" | "content-mapper",
  prefix: string,
  examples: unknown,
) {
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  const platform = compilerPlatform(context);
  const version = context.runtimeBun ?? context.runtimeNode?.slice(1).split(".")[0];
  assert.ok(version, "missing observed host runtime");
  assert.ok(context.runtimeBun ? version === "1.3.14" : version === "22" || version === "24");
  const runtime = { name: context.runtimeBun ? "bun" : "node", version, target: platform.target };
  const selectors = new Map(
    matrix.caseSelectors.filter((s) => s.product === product).map((s) => [s.id, s]),
  );
  const fixture = digest(examples);
  const result: V1ExactCandidateReceiptBundle = {
    schema: V1_EXACT_CANDIDATE_BUNDLE_SCHEMA,
    receipts: [],
  };
  for (const receipt of bundles.flatMap((b) => b.receipts)) {
    const selector = selectors.get(receipt.selectorId);
    assert.ok(selector, "unexpected or duplicate native selector");
    selectors.delete(selector.id);
    assert.equal(receipt.mode, "release");
    assert.equal(receipt.sourceSha, context.candidate);
    assert.equal(receipt.candidateSha, context.candidate);
    assert.equal(receipt.runId, context.run);
    assert.equal(receipt.runAttempt, context.runAttempt);
    assert.equal(receipt.job, context.job);
    assert.equal(receipt.sourceBinarySha256, context.binarySha256);
    assert.equal(receipt.candidateBinarySha256, context.binarySha256);
    assert.equal(receipt.fixtureSha256, fixture);
    assert.equal(receipt.dependencySha256, context.dependencySha256);
    assert.equal(receipt.outcome, "passed");
    assert.deepEqual(receipt.sourcePacket, receipt.candidatePacket);
    assert.deepEqual(receipt.runtime, { ...runtime, ...platform, vue: selector.vue });
    const rows: typeof matrix.requiredRows = matrix.requiredRows.filter(
      (row) =>
        row.product === product &&
        row.vue === selector.vue &&
        row.backend === selector.backend &&
        row.host === runtime.target &&
        row.runtime === runtime.name &&
        row.runtimeVersion === version,
    );
    assert.equal(rows.length, 1);
    result.receipts.push({
      schema: V1_EXACT_CANDIDATE_RECEIPT_SCHEMA,
      id: `${prefix}-host:${receipt.id}:${receipt.receiptSha256}`,
      classification: receipt.case === "negative" ? "automated-negative" : "automated-positive",
      row: rows[0]!.id,
      outcome: "passed",
      qualificationSet: null,
      environment: null,
      source: context.candidate,
      run: context.run,
      runAttempt: context.runAttempt,
      job: context.job,
      fixtureSha256: fixture,
      dependencySha256: context.dependencySha256,
      binarySha256: context.binarySha256,
      runtime,
      manualReason: null,
    });
  }
  assert.equal(selectors.size, 0, "missing native selector");
  validateV1ExactCandidateReceiptBundle(matrix, result, context);
  return result.receipts;
}
