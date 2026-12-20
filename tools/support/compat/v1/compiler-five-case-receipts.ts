import assert from "node:assert/strict";
import { verifyNativeLibc } from "./native-libc.ts";

import { V1_CASES, type buildV1SupportMatrix, type V1Case } from "./support-matrix.ts";
import {
  buildV1FiveCaseShardPlan,
  digestV1FiveCaseValue,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  validateV1FiveCaseReceiptBundles,
  type V1FiveCaseRuntimeIdentity,
} from "./five-case-receipts.ts";
import {
  compilerFiveCaseConfiguration,
  type VdomSourceKind,
  type CompilerBackend,
} from "./compiler-five-case-plan.ts";
import {
  assertCompilerOracle,
  type CompilerOracle,
  type CompilerPacket,
} from "./compiler-five-case-validation.ts";
import type { V1QualificationIdentity } from "./qualification-admission.ts";

export interface CompilerAttempt {
  status: number | null;
  signal: string | null;
  processError: string | null;
  stdoutBase64: string;
  stderrBase64: string;
  packet: CompilerPacket | null;
}

export interface CompilerReceiptContext extends V1QualificationIdentity {
  sourceKind: VdomSourceKind;
  backend?: CompilerBackend;
  job: string;
  fixtureSha256: string;
  dependencySha256: string;
  binarySha256: string;
  buildToken: string;
  runtimeNode?: string;
  runtimeBun?: string;
  architecture?: "x64" | "arm64";
  libc?: "glibc" | "musl";
  platform?: "linux" | "darwin" | "win32";
}

export function compilerPlatform(context: CompilerReceiptContext) {
  const architecture = context.architecture ?? "x64";
  const os = context.platform ?? "linux";
  if (context.libc !== undefined) assert.equal(os, "linux");
  if (context.libc === "musl") {
    assert.ok(
      context.backend === "vdom" || context.backend === "vapor",
      "explicit native renderer",
    );
    assert.equal(context.runtimeBun, undefined);
    assert.match(context.runtimeNode ?? "", /^v24\./u);
    const target =
      architecture === "arm64" ? "aarch64-unknown-linux-musl" : "x86_64-unknown-linux-musl";
    return { os, architecture, libc: "musl", target };
  }
  if (os === "darwin") {
    assert.ok(
      context.backend === "vdom" || context.backend === "vapor",
      "explicit native renderer",
    );
    const target = architecture === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
    return { os, architecture, libc: "none", target };
  }
  if (os === "win32") {
    assert.ok(
      context.backend === "vdom" || context.backend === "vapor",
      "explicit native renderer",
    );
    const target = architecture === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
    return { os, architecture, libc: "msvc", target };
  }
  assert.equal(os, "linux");
  const target =
    architecture === "arm64" ? "aarch64-unknown-linux-gnu" : "x86_64-unknown-linux-gnu";
  return { os, architecture, libc: "glibc", target };
}

function packetIdentity(attempt: CompilerAttempt, kind: V1Case) {
  assert.ok(attempt.packet);
  const rows = attempt.packet.observations.filter((row) => row.case === kind);
  assert.equal(rows.length, 6);
  return {
    diagnosticsSha256: digestV1FiveCaseValue(
      rows.map((row) => ({
        errors: row.native!.errors,
        details: row.native!.errorDetails ?? null,
        warnings: row.native!.warnings,
        reference: row.reference.errors,
        ...(row.jsx
          ? {
              jsxCalls: row.jsx.nativeCalls.map(({ result, failure }) => ({
                errors: result?.errors,
                warnings: result?.warnings,
                failure,
              })),
              sfcCalls: row.jsx.nativeSfcCalls.map(({ result, failure }) => ({
                errors: result?.errors,
                details: result?.errorDetails,
                warnings: result?.warnings,
                failure,
              })),
              nativeFailure: row.jsx.nativeFailure,
              nativeMessages: row.jsx.nativeMessages,
              referenceFailure: row.jsx.referenceFailure,
            }
          : {}),
      })),
    ),
    authoredRangesSha256: digestV1FiveCaseValue(
      rows.map((row) => ({
        map: row.native!.map,
        probe: row.authoredProbe,
        diagnostics: row.native!.errorDetails ?? null,
        ...(row.jsx
          ? {
              jsx: {
                nativeMaps: row.jsx.nativeCalls.map(({ result }) => result?.map),
                sfcMaps: row.jsx.nativeSfcCalls.map(({ result }) => result?.map),
                compiledMap: row.jsx.compiledModule?.map,
                assembledMap: row.jsx.assembledModule?.map,
                nativeMap: row.jsx.nativeModule?.map,
                referenceMap: row.jsx.referenceModule?.map,
                probe: row.jsx.nativeProbe,
              },
            }
          : {}),
      })),
    ),
    editsSha256: digestV1FiveCaseValue({
      compilerTextEdits: "not-applicable: compileSfc returns no authored edits",
      observedInputEdits: rows.map((row) => ({
        filename: row.filename,
        edit: row.inputEdit,
        source: row.source,
      })),
    }),
    generatedOutputSha256: digestV1FiveCaseValue(
      rows.map((row) => ({
        native: row.native,
        referenceCode: row.reference.code,
        nativeRuntime: row.nativeRuntime,
        referenceRuntime: row.referenceRuntime,
        ...(row.nativeOptions ? { nativeOptions: row.nativeOptions } : {}),
        ...(row.jsx ? { jsx: row.jsx } : {}),
      })),
    ),
    orderingSha256: digestV1FiveCaseValue(rows.map((row) => row.id)),
    exitBehaviorSha256: digestV1FiveCaseValue({
      status: attempt.status,
      signal: attempt.signal,
      processError: attempt.processError,
      stdoutBase64: attempt.stdoutBase64,
      stderrBase64: attempt.stderrBase64,
      environment: attempt.packet.environment,
    }),
  };
}

export function compilerFiveCaseBundles(
  root: string,
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  context: CompilerReceiptContext,
  oracle: CompilerOracle,
  attempts: readonly CompilerAttempt[],
) {
  const configuration = compilerFiveCaseConfiguration(context.sourceKind, context.backend);
  const platform = compilerPlatform(context);
  const { architecture } = platform;
  assert.ok(architecture === "x64" || architecture === "arm64");
  assert.equal(attempts.length, 2, "two independent actual processes");
  for (const attempt of attempts) {
    assert.equal(attempt.status, 0, "capture process status");
    assert.equal(attempt.signal, null);
    assert.equal(attempt.processError, null);
    assert.equal(attempt.stderrBase64, "", "capture stderr must stay visible and empty");
    assert.ok(attempt.packet, "complete actual capture packet");
    assertCompilerOracle(root, attempt.packet, oracle, context.sourceKind, configuration.backend);
    assert.equal(attempt.packet.nativeIdentity.sha256, context.binarySha256, "actual loaded image");
    assert.equal(
      attempt.packet.nativeIdentity.token,
      context.buildToken,
      "actual loaded image token",
    );
    assert.equal(attempt.packet.environment.platform, platform.os);
    assert.equal(attempt.packet.environment.architecture, architecture);
    assert.equal(attempt.packet.environment.bun, context.runtimeBun);
    if (context.runtimeBun !== undefined) {
      assert.equal(context.runtimeBun, "1.3.14");
      assert.equal(attempt.packet.environment.node, "v24.3.0");
    }
    const observed = attempt.packet.environment.node;
    if (context.runtimeNode !== undefined) assert.equal(observed, context.runtimeNode);
    assert.match(observed, /^v(?:22|24)\./u);
    verifyNativeLibc(platform, attempt.packet.environment);
  }
  const runtime: V1FiveCaseRuntimeIdentity = {
    name: context.runtimeBun ? "bun" : "node",
    version: context.runtimeBun ?? attempts[0]!.packet!.environment.node.slice(1).split(".")[0]!,
    ...platform,
    vue: configuration.vue,
  };
  const plan = buildV1FiveCaseShardPlan(matrix, "release", 8);
  const receipts = V1_CASES.map((kind) => {
    const selector = matrix.caseSelectors.find(
      (row) => row.id === `${configuration.combination}/${kind}`,
    );
    assert.ok(selector);
    const shard = plan.shards.find((row) => row.selectorIds.includes(selector.id));
    assert.ok(shard);
    const sourcePacket = packetIdentity(attempts[0]!, kind);
    const candidatePacket = packetIdentity(attempts[1]!, kind);
    assert.deepEqual(candidatePacket, sourcePacket, `${kind}: independent process behavior`);
    return sealV1FiveCaseReceipt({
      schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
      id: `${configuration.receiptPrefix}:${kind}`,
      selectorId: selector.id,
      selectorSha256: selector.selectorSha256,
      combinationId: selector.combinationId,
      case: kind,
      sourceSha: context.candidate,
      candidateSha: context.candidate,
      mode: "release",
      runId: context.run,
      runAttempt: context.runAttempt,
      job: context.job,
      shardIndex: shard.index,
      shardTotal: shard.total,
      outcome: "passed",
      reason: null,
      fixtureSha256: context.fixtureSha256,
      dependencySha256: context.dependencySha256,
      runtime,
      runtimeSha256: digestV1FiveCaseValue(runtime),
      sourceBinarySha256: context.binarySha256,
      candidateBinarySha256: context.binarySha256,
      sourcePacket,
      candidatePacket,
    });
  });
  const bundles = plan.shards.flatMap((shard) => {
    const owned = receipts.filter((receipt) => receipt.shardIndex === shard.index);
    return owned.length === 0
      ? []
      : [
          sealV1FiveCaseReceiptBundle({
            schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
            id: `${configuration.receiptPrefix}:shard-${shard.index}`,
            sourceSha: context.candidate,
            candidateSha: context.candidate,
            mode: "release",
            runId: context.run,
            runAttempt: context.runAttempt,
            shardIndex: shard.index,
            shardTotal: shard.total,
            receipts: owned,
          }),
        ];
  });
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  return bundles;
}
