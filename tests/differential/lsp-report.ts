import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect, isDeepStrictEqual } from "node:util";
import { validateBuildReceipt } from "./build-receipt.ts";
import { sha256, validateResultEnvelope } from "./harness.mjs";
import {
  fixtureLanguageId,
  initializeCapabilities,
  materializeWorkspace,
  NATIVE_REASON,
} from "./lsp-manifest.ts";
import { decodeFrames } from "./lsp-wire.ts";
import { validateLspWorkspace } from "./lsp-workspace.ts";
import { sourceSessionUnsupportedLegacy } from "./lsp-source-sessions.ts";
import {
  COMPLETION_RESOLVE_IDS,
  completionNativeProducer,
} from "./lsp-completion-native-witness.ts";
import {
  withCompletionResolveDataSuccessor,
  type CompletionResolveContext,
} from "./lsp-completion-resolve-successor.ts";
import {
  hasCapabilities,
  type JsonRpcMessage,
  type LspFixture,
  type WireObservation,
  type ResponseComparison,
  type LoadedLspManifest,
  type LspReport,
  type BuildIdentity,
} from "./lsp-types.ts";

function uniqueResponse(messages: JsonRpcMessage[], id: number): JsonRpcMessage {
  const responses = messages.filter((message) => message.id === id && !message.method);
  assert.equal(responses.length, 1, `one complete response required for request ${id}`);
  assert(responses[0]);
  return responses[0];
}

export function inspectLspObservation(
  fixture: LspFixture,
  observation: WireObservation,
  completionContext?: CompletionResolveContext,
): ResponseComparison[] {
  assert.equal(observation.exitStatus, 0, "successful shutdown is required");
  assert.equal(observation.signal, null);
  assert.equal(observation.processError, null);
  for (const stream of ["client", "server"] as const) {
    assert.equal(typeof observation[`${stream}WireBase64`], "string");
    const bytes = Buffer.from(observation[`${stream}WireBase64`], "base64");
    assert.equal(sha256(bytes), observation[`${stream}WireSha256`]);
  }
  const workspaceUri = observation.workspaceUri;
  assert(typeof workspaceUri === "string");
  assert.equal(new URL(workspaceUri).protocol, "file:");
  const workspace = fileURLToPath(workspaceUri);
  assert.equal(pathToFileURL(workspace).href, workspaceUri, "canonical workspace URI required");
  const entryUri = pathToFileURL(path.join(workspace, fixture.entry)).href;
  const client = decodeFrames(Buffer.from(observation.clientWireBase64, "base64")).messages;
  const server = decodeFrames(Buffer.from(observation.serverWireBase64, "base64")).messages;
  const replies = server.filter((message) => Object.hasOwn(message, "id") && !message.method);
  assert.equal(replies.length, fixture.requests.length + 2, "all server replies must be accounted");
  assert.deepEqual(
    replies.map((reply) => reply.id),
    Array.from({ length: fixture.requests.length + 2 }, (_, index) => index + 1),
    "sequential requests must retain response order and identity",
  );
  const opensDocument = fixture.data.openDocument !== false;
  assert.equal(
    client.length,
    fixture.requests.length + (opensDocument ? 5 : 4),
    "complete authored lifecycle required",
  );
  const initializeParams = client[0]?.params;
  assert(initializeParams && Number.isSafeInteger(initializeParams.processId));
  assert.deepEqual(client[0], {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      processId: initializeParams.processId,
      rootUri: workspaceUri,
      capabilities: initializeCapabilities(fixture),
      initializationOptions: fixture.initializationOptions,
      workspaceFolders: [{ uri: workspaceUri, name: path.basename(workspace) }],
    },
  });
  const initialize = uniqueResponse(server, 1);
  assert.equal(initialize.jsonrpc, "2.0");
  assert(!Object.hasOwn(initialize, "error") && hasCapabilities(initialize));
  assert.deepEqual(client[1], { jsonrpc: "2.0", method: "initialized", params: {} });
  if (opensDocument) {
    assert.deepEqual(client[2], {
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: {
        textDocument: {
          uri: entryUri,
          languageId: fixtureLanguageId(fixture.data),
          version: fixture.data.documentVersion,
          text: fixture.files
            .find((file) => file.runtimePath === fixture.entry)
            ?.bytes.toString("utf8"),
        },
      },
    });
  }
  const diagnosticsIndex = server.findIndex(
    (message) =>
      message.method === "textDocument/publishDiagnostics" &&
      message.params?.uri === entryUri &&
      message.params?.version === fixture.data.documentVersion &&
      Array.isArray(message.params?.diagnostics),
  );
  if (opensDocument) {
    assert(diagnosticsIndex >= 0, "exact entry and version diagnostics are required");
    if (fixture.data.initialDiagnostics !== undefined) {
      assert.deepEqual(
        server[diagnosticsIndex]?.params?.diagnostics,
        materializeWorkspace(fixture.data.initialDiagnostics, workspaceUri),
        "complete configured initial diagnostic packet must match",
      );
    }
  } else {
    assert.equal(diagnosticsIndex, -1, "unopened sessions must not invent readiness diagnostics");
  }
  const requestOffset = opensDocument ? 3 : 2;
  const comparisons = fixture.requests.map((request, index) => {
    const id = index + 2;
    assert.deepEqual(client[index + requestOffset], {
      jsonrpc: "2.0",
      id,
      method: request.method ?? fixture.data.method,
      params: {
        ...((request.method ?? fixture.data.method) === "workspace/symbol"
          ? {}
          : { textDocument: { uri: entryUri } }),
        ...request.params,
      },
    });
    const response = uniqueResponse(server, id);
    if (opensDocument) {
      assert(server.indexOf(response) > diagnosticsIndex, "response must follow readiness");
    }
    const expected = {
      jsonrpc: "2.0",
      id,
      ...(request.error === undefined
        ? { result: materializeWorkspace(request.result, workspaceUri) }
        : { error: request.error }),
    };
    const successor = withCompletionResolveDataSuccessor(
      fixture,
      expected,
      observation,
      completionContext,
    );
    return { requestId: id, state: isDeepStrictEqual(response, successor) ? "equal" : "different" };
  });
  const shutdownId = fixture.requests.length + 2;
  assert.deepEqual(client.at(-2), { jsonrpc: "2.0", id: shutdownId, method: "shutdown" });
  assert.deepEqual(uniqueResponse(server, shutdownId), {
    jsonrpc: "2.0",
    id: shutdownId,
    result: null,
  });
  assert.deepEqual(client.at(-1), { jsonrpc: "2.0", method: "exit" });
  return comparisons;
}

export function validateLspReport(
  loaded: LoadedLspManifest,
  report: LspReport,
  expectedBuild: BuildIdentity,
) {
  validateResultEnvelope(loaded, report, expectedBuild.sourceRevision);
  assert.deepEqual(report.argv, ["lsp"]);
  if (report.buildReceipt) {
    // Receipt-less failed launches carry only the source revision. A claimed
    // executable observation must supply the complete expected identity.
    const { sourceRevision, binaryPath, binarySha256, cliVersion } = expectedBuild;
    assert(typeof binaryPath === "string", "source receipt requires expected binaryPath");
    assert(typeof binarySha256 === "string", "source receipt requires expected binarySha256");
    assert(typeof cliVersion === "string", "source receipt requires expected cliVersion");
    validateBuildReceipt(report.buildReceipt, {
      sourceRevision,
      binaryPath,
      binarySha256,
      cliVersion,
    });
  }
  if (report.binary) {
    assert(report.buildReceipt, "completed executable observations require a source-build receipt");
    assert(report.binaryProbe, "raw executable version probe is required");
    assert.equal(report.binaryProbe.exitStatus, 0);
    assert.equal(report.binaryProbe.signal, null);
    assert.equal(report.binaryProbe.processError, null);
    assert.equal(
      Buffer.from(report.binaryProbe.stdoutBase64, "base64").toString().trim(),
      expectedBuild.cliVersion,
    );
    assert.deepEqual(report.binary, {
      path: expectedBuild.binaryPath,
      sha256: expectedBuild.binarySha256,
      version: expectedBuild.cliVersion,
    });
  }
  const rows = new Map(report.rows.map((row) => [row.id, row]));
  const summary = {
    plannedCases: loaded.cases.length,
    legacyMatches: 0,
    legacyFailures: 0,
    legacyUnsupported: 0,
    baselineDrift: 0,
    nativeUnsupported: loaded.cases.length,
    pairedComparisons: 0,
    nativeHandled: 0,
    nativeEquivalent: 0,
  };
  for (const fixture of loaded.cases) {
    const row = rows.get(fixture.id);
    assert(row, "every planned row is required");
    assert.deepEqual(row.native, { state: "unsupported", reason: NATIVE_REASON });
    assert.deepEqual(row.comparison, { state: "not-compared", reason: NATIVE_REASON });
    if (fixture.data.sourceSession) {
      assert.deepEqual(
        row.legacy,
        sourceSessionUnsupportedLegacy(fixture.data.sourceSession),
        "an unsupported source session cannot claim wire or reference credit",
      );
      summary.legacyUnsupported += 1;
      continue;
    }
    assert.equal(row.legacy.comparator, "complete-jsonrpc-response");
    assert(["completed", "failed"].includes(row.legacy.state));
    validateLspWorkspace(
      fixture,
      row.legacy.workspace,
      row.legacy.state === "completed",
      row.legacy.observation?.workspaceUri,
    );
    if (row.legacy.state === "failed") {
      assert.equal(row.legacy.verdict, "failed");
      assert(typeof row.legacy.error === "string");
      assert(row.legacy.error.length > 0);
      summary.legacyFailures += 1;
    } else {
      assert(report.binary, "completed response comparison requires executable identity");
      assert(row.legacy.observation, "complete wire observation required");
      const producer = COMPLETION_RESOLVE_IDS.some((id) => id === fixture.id)
        ? completionNativeProducer(fileURLToPath(new URL("../../", import.meta.url)))
        : undefined;
      const comparisons = inspectLspObservation(
        fixture,
        row.legacy.observation,
        producer ? { build: expectedBuild, producer } : undefined,
      );
      assert.deepEqual(row.legacy.responses, comparisons, "forged response comparison");
      const matched = comparisons.every((comparison) => comparison.state === "equal");
      assert.equal(row.legacy.verdict, matched ? "matched-reference" : "baseline-drift");
      summary[matched ? "legacyMatches" : "baselineDrift"] += 1;
    }
  }
  assert.deepEqual(report.summary, summary, "every planned LSP case must remain accounted");
  return summary;
}

/** Capture a detached whole record without changing the existing first verdict. */
export function validateCapturedLspReport(
  loaded: LoadedLspManifest,
  report: LspReport,
  build: BuildIdentity,
  capture?: (report: Readonly<LspReport>) => void,
) {
  if (capture === undefined) return validateLspReport(loaded, report, build);
  let failure: { error: unknown } | undefined;
  try {
    capture(structuredClone(report));
  } catch (error) {
    failure = { error };
  }
  let summary: ReturnType<typeof validateLspReport>;
  try {
    summary = validateLspReport(loaded, report, build);
  } catch (primary) {
    if (failure) retainCaptureFailure(report, failure.error);
    throw primary;
  }
  if (failure) {
    retainCaptureFailure(report, failure.error);
    // Failed product records retain their caller-owned verdict and first cause.
    if (summary.legacyFailures === 0 && summary.baselineDrift === 0) throw failure.error;
  }
  return summary;
}

function retainCaptureFailure(report: LspReport, error: unknown): void {
  try {
    console.error(
      "LSP whole-report capture failure (secondary):",
      inspect(error, {
        depth: null,
        showHidden: true,
        maxArrayLength: null,
        maxStringLength: null,
        getters: false,
        customInspect: false,
      }),
    );
    console.error(`LSP whole-report capture fallback ${JSON.stringify(report)}`);
  } catch {
    // A closed diagnostic stream must not replace the original primary failure.
  }
}
