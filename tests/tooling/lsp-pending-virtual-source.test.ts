import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  assertCompletePendingVirtualResponses,
  PENDING_VIRTUAL_INITIALIZE,
  PENDING_VIRTUAL_REQUESTS,
  readPendingVirtualSourceSession,
} from "../differential/lsp-pending-virtual-source.ts";
import { isDiagnosticsForUri } from "./support/lsp/assertions.ts";
import { ownedSessionDirectory } from "./support/lsp/javascript-workspace-captures.ts";
import { root, testOutputRoot } from "./support/lsp/paths.ts";
import type { JsonRpcMessage } from "./support/lsp/protocol.ts";
import { LspSession } from "./support/lsp/session.ts";
import {
  snapshotSessionCaptures,
  verifySessionCaptures,
} from "./support/lsp/verify-session-captures.ts";

test("warm art projections answer an immediate unsaved change with current complete references", async () => {
  const fixture = readPendingVirtualSourceSession(root);
  const evidence = path.join(root, "target/differential/lsp-pending-virtual-source");
  const captures = path.join(root, "target/differential/lsp-sessions");
  for (const directory of [evidence, captures, testOutputRoot])
    fs.mkdirSync(directory, { recursive: true });
  const workspace = fs.mkdtempSync(path.join(testOutputRoot, "pending-virtual-source-"));
  const workspaceUri = pathToFileURL(workspace).href;
  const source = fixture.files.get("Warm.art.vue")!.toString("utf8");
  const changed = fixture.files.get("transition/changed.art.vue")!.toString("utf8");
  const expected = JSON.parse(
    JSON.stringify(fixture.expected).replaceAll("${workspace}", workspaceUri),
  ) as typeof fixture.expected;
  for (const file of ["Child.vue", "tsconfig.json"])
    fs.writeFileSync(path.join(workspace, file), fixture.files.get(file)!);
  for (const file of ["Warm.art.vue", "Foreign.art.vue"])
    fs.writeFileSync(path.join(workspace, file), source);
  const before = fs.readdirSync(captures);
  const captureSnapshot = snapshotSessionCaptures(root);
  const responses: JsonRpcMessage[] = [];
  const session = new LspSession({
    repoRoot: root,
    binary: path.join(root, "target/ci", process.platform === "win32" ? "vize.exe" : "vize"),
  });
  session.responseObservers.push((message) => responses.push(message));
  let primary: unknown;
  const cleanupErrors: unknown[] = [];
  try {
    await session.initialize(workspace, PENDING_VIRTUAL_INITIALIZE);
    for (const file of ["Foreign.art.vue", "Warm.art.vue"])
      session.notify("textDocument/didOpen", {
        textDocument: {
          uri: pathToFileURL(path.join(workspace, file)).href,
          languageId: "art-vue",
          version: 1,
          text: source,
        },
      });
    await session.waitForNotification("textDocument/publishDiagnostics", (params) =>
      isDiagnosticsForUri(params, `${workspaceUri}/Warm.art.vue`),
    );
    for (const [index, plan] of PENDING_VIRTUAL_REQUESTS.entries()) {
      if (index === 3)
        session.notify("textDocument/didChange", {
          textDocument: { uri: `${workspaceUri}/Warm.art.vue`, version: 2 },
          contentChanges: [{ text: changed }],
        });
      // The changed request follows didChange immediately, without a publication wait.
      assert.deepEqual(
        await session.request("textDocument/references", {
          textDocument: { uri: `${workspaceUri}/${plan.file}` },
          position: { line: 1, character: 12 },
          context: { includeDeclaration: plan.includeDeclaration },
        }),
        expected[index]!.result,
      );
    }
    assert.equal(fs.readFileSync(path.join(workspace, "Warm.art.vue"), "utf8"), source);
    assert.equal(fs.readFileSync(path.join(workspace, "Foreign.art.vue"), "utf8"), source);
  } catch (error) {
    primary = error;
  } finally {
    try {
      await session.shutdown();
    } catch (error) {
      cleanupErrors.push(error);
    }
    try {
      await session.waitForClosed();
      assert(session.exitedGracefully, "the source CLI must exit zero with stdio EOF");
      assertCompletePendingVirtualResponses(responses, expected);
      const verified = verifySessionCaptures(root, captureSnapshot);
      assert.equal(verified.sessions.length, 1, "one complete source-bound raw session");
      fs.writeFileSync(
        path.join(evidence, "verified-captures.json"),
        JSON.stringify(verified, null, 2) + "\n",
      );
    } catch (error) {
      cleanupErrors.push(error);
    }
    try {
      const directory = ownedSessionDirectory(before, fs.readdirSync(captures), process.pid);
      fs.cpSync(path.join(captures, directory), path.join(evidence, "source-session"), {
        recursive: true,
      });
    } catch (error) {
      cleanupErrors.push(error);
    }
    fs.writeFileSync(
      path.join(evidence, "complete-observations.json"),
      JSON.stringify(
        {
          sourceSha: process.env.SOURCE_SHA ?? null,
          caseSha256: fixture.caseSha256,
          source,
          changed,
          responses,
          stderr: session.stderrText,
          exitedGracefully: session.exitedGracefully,
          error: primary instanceof Error ? (primary.stack ?? primary.message) : primary,
          cleanupErrors: cleanupErrors.map((error) => String(error)),
        },
        null,
        2,
      ) + "\n",
    );
    fs.rmSync(workspace, { recursive: true, force: true });
  }
  if (primary !== undefined) throw primary;
  assert.deepEqual(cleanupErrors, []);
});
