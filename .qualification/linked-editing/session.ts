import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LspSession } from "../../tests/tooling/support/lsp/session.ts";
import { baselineObserver } from "../../tests/performance/support/current-baseline/observer.ts";
import type { JsonRpcMessage } from "../../tests/tooling/support/lsp/protocol.ts";
import { asNumber, asRecord, asString, readJson } from "../../tools/support/json-value.ts";
import { disposition, loadPlan, save } from "./plan.ts";

async function main(): Promise<void> {
  assert.equal(process.platform, "linux");
  assert.equal(process.version, "v24.14.0");
  const file = process.argv[2];
  assert(file);
  const config = asRecord(readJson(file)),
    output = asString(config.output),
    sourceRoot = asString(config.sourceRoot),
    workspace = asString(config.workspace);
  assert.equal(process.env.VIZE_LSP_CURRENT_BASELINE, output);
  assert.equal(process.env.VIZE_LSP_REQUIRE_SOURCE_BUILD, "1");
  assert.equal(process.env.VIZE_LSP_BUILD_RECIPE, "cargo build --release -p vize");
  const plan = loadPlan(),
    number = asNumber(config.globalRow),
    row = plan.rows[number - 1];
  assert(row && row.globalRow === number);
  const selection = disposition(row),
    fixture = plan.fixtures.get(selection.fixture)!;
  assert.equal(config.protocolHash, plan.protocolHash);
  const uri = pathToFileURL(path.join(workspace, "App.vue")).href;
  assert.deepEqual(fs.readFileSync(path.join(workspace, "App.vue")), fixture.before);
  save(path.join(output, "fixture.json"), {
    row,
    selection,
    protocolHash: plan.protocolHash,
    before: fixture.before.toString("utf8"),
    after: fixture.after.toString("utf8"),
    workspace,
    policy: "one unsaved full-text editor edit; physical file stays original",
  });
  const responses: JsonRpcMessage[] = [],
    notifications: unknown[] = [],
    errors: unknown[] = [];
  const started = Date.now(),
    workEnd = Math.min(asNumber(config.workDeadline), started + 90_000);
  let session: LspSession | undefined;
  const available = () =>
    assert(
      Date.now() + 30_000 <= workEnd,
      "observation has no remaining complete original30s RPC budget",
    );
  const remember = (error: unknown) =>
    errors.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
  try {
    available();
    session = new LspSession({
      repoRoot: sourceRoot,
      binary: path.join(sourceRoot, "target/ci/vize"),
    });
    session.responseObservers.push((message) => responses.push(message));
    session.notificationObservers.push((method, params) => notifications.push({ method, params }));
    await session.initialize(workspace, {
      editor: true,
      lint: false,
      typecheck: false,
      ecosystem: false,
      ...(selection.native === undefined ? {} : { nativeLinkedEditing: selection.native }),
    });
    session.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "vue", version: 1, text: fixture.before.toString("utf8") },
    });
    available();
    assert.deepEqual(
      await session.request("textDocument/linkedEditingRange", {
        textDocument: { uri },
        position: fixture.beforeRequest.position,
      }),
      fixture.beforeRequest.result,
    );
    for (let index = 0; index < 128; index++) {
      available();
      assert.deepEqual(
        await session.request("textDocument/linkedEditingRange", {
          textDocument: { uri },
          position:
            index % 2 === 0
              ? fixture.beforeRequest.position
              : fixture.beforeRequest.closingPosition,
        }),
        fixture.beforeRequest.result,
      );
    }
    available();
    assert.deepEqual(
      await session.waitForNotification("textDocument/publishDiagnostics", (value) => {
        const packet = asRecord(value);
        return packet.uri === uri && packet.version === 1;
      }),
      { uri, version: 1, diagnostics: [] },
    );
    available();
    session.notify("textDocument/didChange", {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: fixture.after.toString("utf8") }],
    });
    available();
    assert.deepEqual(
      await session.request("textDocument/linkedEditingRange", {
        textDocument: { uri },
        position: fixture.afterRequest.position,
      }),
      fixture.afterRequest.result,
    );
    available();
    assert.deepEqual(
      await session.waitForNotification("textDocument/publishDiagnostics", (value) => {
        const packet = asRecord(value);
        return packet.uri === uri && packet.version === 2;
      }),
      { uri, version: 2, diagnostics: [] },
    );
    assert(
      Date.now() + 2_000 <= workEnd,
      "quiescent observation cannot fit the registered work budget",
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
  } catch (error) {
    remember(error);
  } finally {
    if (session) {
      try {
        await session.shutdown();
      } catch (error) {
        remember(error);
      }
      try {
        await session.waitForClosed();
        assert(session.exitedGracefully, "actual successful process exit and EOF required");
      } catch (error) {
        remember(error);
      }
    }
    const observer = baselineObserver();
    if (observer) {
      try {
        await observer.closed;
      } catch (error) {
        remember(error);
      }
      if (observer.failure !== null) errors.push(observer.failure);
    } else errors.push("no actual source-bound BaselineObserver");
    try {
      assert.deepEqual(fs.readFileSync(path.join(workspace, "App.vue")), fixture.before);
    } catch (error) {
      remember(error);
    }
    save(path.join(output, "outcome.json"), {
      globalRow: row.globalRow,
      observerPid: process.pid,
      protocolHash: plan.protocolHash,
      row,
      selection,
      responses,
      notifications,
      errors,
      workStartedAt: started,
      workEnd,
      exitedGracefully: session?.exitedGracefully ?? false,
      stdoutEOFObserved: session !== undefined && errors.length === 0,
    });
  }
  assert.deepEqual(
    errors,
    [],
    "complete failed evidence stays retained and never becomes a fast sample",
  );
}

await main();
