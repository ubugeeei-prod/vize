// Synthetic protocol fixtures; these never grant product qualification evidence.
import {
  digestV1FiveCaseValue,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  type V1FiveCaseMode,
  type V1FiveCaseRuntimeIdentity,
} from "../../../tools/support/compat/v1/five-case-receipts.ts";
import { MUSEA_VUE3_INTEGRATIONS } from "../../../tools/support/compat/v1/product-profiles.ts";
import { candidate, hash, matrix, runIdentity } from "./v1-exact-candidate-receipts.ts";
import type { V1QualificationIdentity } from "../../../tools/support/compat/v1/qualification-admission.ts";

export function completeFiveCaseBundle(
  identity: V1QualificationIdentity = {
    candidate,
    run: runIdentity.run,
    runAttempt: runIdentity.runAttempt,
  },
  mode: V1FiveCaseMode = "release",
) {
  const host = matrix.environments.hostRuntimeCombinations.find(
    ({ target }) => !target.startsWith("wsl2-"),
  )!;
  const receipts = matrix.caseSelectors.flatMap((selector) => {
    const runtime: V1FiveCaseRuntimeIdentity = {
      name: host.runtime,
      version: host.version,
      target: host.target,
      os: host.os,
      architecture: host.architecture,
      libc: host.libc,
      vue: selector.vue,
    };
    const packet = {
      diagnosticsSha256: hash(`${selector.id}:diagnostics`),
      authoredRangesSha256: hash(`${selector.id}:ranges`),
      editsSha256: hash(`${selector.id}:edits`),
      generatedOutputSha256: hash(`${selector.id}:output`),
      orderingSha256: hash(`${selector.id}:order`),
      exitBehaviorSha256: hash(`${selector.id}:exit`),
    };
    const body = {
      schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
      id: `test:${selector.id}`,
      selectorId: selector.id,
      selectorSha256: selector.selectorSha256,
      combinationId: selector.combinationId,
      case: selector.case,
      sourceSha: identity.candidate,
      candidateSha: identity.candidate,
      mode,
      runId: identity.run,
      runAttempt: identity.runAttempt,
      job: "test-fixture",
      shardIndex: 0,
      shardTotal: 1,
      outcome: "passed",
      reason: null,
      fixtureSha256: hash(`${selector.id}:fixture`),
      dependencySha256: hash("test-lock"),
      runtime,
      runtimeSha256: digestV1FiveCaseValue(runtime),
      sourceBinarySha256: hash("test-source-binary"),
      candidateBinarySha256: hash("test-candidate-binary"),
      sourcePacket: packet,
      candidatePacket: { ...packet },
    } as const;
    if (!selector.requiredQualificationSets.includes("musea-vue3-integrations"))
      return [sealV1FiveCaseReceipt(body)];
    return MUSEA_VUE3_INTEGRATIONS.map((museaIntegration) =>
      sealV1FiveCaseReceipt({ ...body, id: `${body.id}:${museaIntegration}`, museaIntegration }),
    );
  });
  return sealV1FiveCaseReceiptBundle({
    schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
    id: "test:five-cases",
    sourceSha: identity.candidate,
    candidateSha: identity.candidate,
    mode,
    runId: identity.run,
    runAttempt: identity.runAttempt,
    shardIndex: 0,
    shardTotal: 1,
    receipts,
  });
}
