import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { readAdmittedLinkedSession } from "../differential/lsp-admitted-linked-editing.ts";
import { root, testOutputRoot } from "./support/lsp/paths.ts";
import { ownedSessionDirectory } from "./support/lsp/javascript-workspace-captures.ts";
import type { JsonRpcMessage } from "./support/lsp/protocol.ts";
import { LspRequestError, LspSession } from "./support/lsp/session.ts";

test("normal source CLI preserves complete admitted and opted-out linked edit histories", async () => {
  const fixture = readAdmittedLinkedSession(root);
  const observations: unknown[] = [];
  const evidence = path.join(root, "target/differential/lsp-admitted-linked-editing");
  const captures = path.join(root, "target/differential/lsp-sessions");
  fs.mkdirSync(evidence, { recursive: true });
  fs.mkdirSync(captures, { recursive: true });
  fs.mkdirSync(testOutputRoot, { recursive: true });
  try {
    for (const nativeLinkedEditing of fixture.initialize.nativeLinkedEditing) {
      const scenario = fixture.expected.find(
        (row) => row.nativeLinkedEditing === nativeLinkedEditing,
      )!;
      const workspace = fs.mkdtempSync(path.join(testOutputRoot, "admitted-linked-"));
      const file = path.join(workspace, "App.vue");
      const uri = pathToFileURL(file).href;
      const responses: JsonRpcMessage[] = [];
      const before = fs.readdirSync(captures);
      const session = new LspSession({
        repoRoot: root,
        binary: path.join(root, "target/ci", process.platform === "win32" ? "vize.exe" : "vize"),
      });
      session.responseObservers.push((message) => responses.push(message));
      let primary: unknown;
      const cleanupErrors: unknown[] = [];
      try {
        await session.initialize(workspace, {
          ...fixture.initialize.initializationOptions,
          nativeLinkedEditing,
        });
        for (const [index, name] of [
          "App.vue",
          "transition/malformed.vue",
          "transition/repaired.vue",
        ].entries()) {
          const source = fixture.files.get(name)!.toString("utf8");
          fs.writeFileSync(file, source);
          if (index === 0) {
            session.notify("textDocument/didOpen", {
              textDocument: { uri, languageId: "vue", version: 1, text: source },
            });
          } else {
            session.notify("textDocument/didChange", {
              textDocument: { uri, version: index + 1 },
              contentChanges: [{ text: source }],
            });
          }
          const expected = scenario.responses[index]!;
          const request = session.request("textDocument/linkedEditingRange", {
            textDocument: { uri },
            position: fixture.initialize.positions[index],
          });
          if (expected.error) {
            await assert.rejects(request, (error: unknown) => {
              assert(error instanceof LspRequestError);
              assert.equal(error.code, expected.error!.code);
              assert.equal(error.id, expected.id);
              assert.equal(error.method, "textDocument/linkedEditingRange");
              assert.equal(error.message, `${error.method}: ${expected.error!.message}`);
              return true;
            });
          } else {
            assert.deepEqual(await request, expected.result);
          }
          assert.deepEqual(
            responses.find(({ id }) => id === expected.id),
            expected,
          );
        }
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
          assert(session.exitedGracefully, "the real source CLI must exit zero with stdio EOF");
          assert.deepEqual(
            responses.find(({ id }) => id === 5),
            {
              jsonrpc: "2.0",
              id: 5,
              result: null,
            },
          );
        } catch (error) {
          cleanupErrors.push(error);
        }
        try {
          const directory = ownedSessionDirectory(before, fs.readdirSync(captures), process.pid);
          fs.cpSync(
            path.join(captures, directory),
            path.join(evidence, scenario.nativeLinkedEditing ? "native" : "legacy"),
            { recursive: true },
          );
        } catch (error) {
          cleanupErrors.push(error);
        }
        observations.push({
          nativeLinkedEditing: scenario.nativeLinkedEditing,
          responses,
          stderr: session.stderrText,
          exitedGracefully: session.exitedGracefully,
          error: primary instanceof Error ? (primary.stack ?? primary.message) : primary,
          cleanupErrors: cleanupErrors.map((error) => String(error)),
        });
        fs.rmSync(workspace, { recursive: true, force: true });
      }
      if (primary !== undefined) throw primary;
      assert.deepEqual(cleanupErrors, []);
    }
  } finally {
    fs.writeFileSync(
      path.join(evidence, "complete-observations.json"),
      JSON.stringify(
        { sourceSha: process.env.SOURCE_SHA ?? null, caseSha256: fixture.caseSha256, observations },
        null,
        2,
      ) + "\n",
    );
  }
});
