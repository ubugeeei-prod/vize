// Closed authored readiness case: generic initial reply and native event controls.
import assert from "node:assert/strict";
import type { FixtureData, LspFixture } from "./lsp-types.ts";

export const DOCUMENT_PREPARATION_ID = "lsp/regression/document-preparation-readiness";
export const DOCUMENT_PREPARATION_DIRECTORY = "document-preparation-readiness";

export function loadDocumentPreparationReadiness(
  data: FixtureData,
  files: ReadonlyMap<string, Buffer>,
  expected: unknown,
): LspFixture["requests"] {
  assert.equal(data.id, DOCUMENT_PREPARATION_ID);
  assert.equal(data.method, "textDocument/codeLens");
  assert.equal(data.entry, "App.vue");
  assert.equal(data.documentVersion, 1);
  assert.equal(data.openDocument, undefined);
  assert.equal(data.sourceSession, undefined);
  assert.deepEqual(data.initializationOptions, {
    editor: true,
    lint: false,
    typecheck: false,
    codeLens: true,
  });
  assert.deepEqual((data as FixtureData & { readinessControl?: unknown }).readinessControl, {
    version: 1,
    events: "protocol/readiness-events.json",
    nativeExecutor: "crates/vize_maestro/src/server/document_readiness/tests/milestones.rs",
    scope:
      "admitted occurrence publication, diagnostic tails, receive-order saturation, accepted-source authority, explicit-save continuations, cancelled readers, workspace predecessors and same-version close/reopen",
  });
  assert.deepEqual([...files.keys()], ["App.vue", "Changed.vue", "protocol/readiness-events.json"]);
  const read = (name: string) => {
    const bytes = files.get(name);
    assert.ok(bytes, `missing readiness input: ${name}`);
    return bytes;
  };
  assert.notEqual(read("App.vue").toString(), read("Changed.vue").toString());
  const events = JSON.parse(read("protocol/readiness-events.json").toString("utf8"));
  const lens = (line: number, count: number) => ({
    command: {
      command: "vize.findReferences",
      title: `${count} template/style reference${count === 1 ? "" : "s"}`,
    },
    range: { start: { line, character: 0 }, end: { line, character: 0 } },
  });
  assert.deepEqual(expected, [lens(1, 2), lens(2, 2)]);
  assert.deepEqual(events, {
    schema: "vize.lsp.document-preparation.readiness-events",
    version: 1,
    initialSource: "App.vue.txt",
    changedSource: "Changed.vue.txt",
    initialVersion: 1,
    changeVersion: 2,
    reopenVersion: 1,
    method: "textDocument/codeLens",
    saturation: { queueCapacity: 100, concurrency: 4, readerIds: [10, 11, 12], changedReplyId: 13 },
    cancelledCode: -32800,
    supersededCode: -32801,
    phases: [
      "admitted-before-occurrences",
      "ready-before-diagnostic-tail",
      "close-enqueued-before-tail",
      "claimed-before-first-enqueue",
    ],
    changedExpected: [lens(3, 1)],
    authority: {
      acceptedVersion: 3,
      rejectedVersion: 2,
      rejectedText: "<template>rejected stale mutation</template>\n",
      duplicateClosePreservesAcceptedOwner: true,
      orphanLiveOwnerRetires: true,
    },
    saves: {
      rejectedVersion: 0,
      capturedPreparationOnly: true,
      noOpInheritsAcceptedSource: true,
      refuseSameVersionReopenBeforeNewPreparation: true,
      untrackedLiveRevisionFallback: true,
      expiredLiveWeakRefuses: true,
    },
    readers: {
      formatters: [
        "textDocument/formatting",
        "textDocument/rangeFormatting",
        "textDocument/onTypeFormatting",
      ],
      historicalSource: "lsp/fix-history/incremental-unicode-separators-6276",
      workspaceMethods: ["workspace/symbol", "workspace/willRenameFiles"],
    },
  });
  return [{ params: {}, result: expected }];
}
