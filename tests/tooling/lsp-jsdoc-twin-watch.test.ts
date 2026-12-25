import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { LspWire } from "../differential/lsp-wire.ts";
import { VIZE_BIN, requireVizeAndCorsaBins, CORSA_BIN } from "../_helpers/apps.ts";
import { root } from "./support/lsp/paths.ts";
import { resolveVizeLaunchCommand } from "./support/lsp/launch.ts";
import { sourceLspRuntimeEnvironment } from "./support/lsp/runtime-environment.ts";

const fixture = path.join(root, "tests/_fixtures/differential/lsp/jsdoc-twin-watch");
const source = fs.readFileSync(path.join(fixture, "App.vue.txt"), "utf8");
const typedDiagnostic = {
  code: 2345,
  message: "Argument of type 'string' is not assignable to parameter of type 'number'.",
  range: { start: { line: 2, character: 7 }, end: { line: 2, character: 14 } },
  severity: 1,
  source: "vize/types",
};

async function scenario(extension: string, initiallyPresent: boolean): Promise<void> {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "vize-jsdoc-twin-"));
  const uri = (name: string) => pathToFileURL(path.join(workspace, name)).href;
  const importer = uri("App.vue");
  const twin = path.join(workspace, `Child.vue.${extension}`);
  const createTwin = () => fs.copyFileSync(path.join(fixture, "twin.js.txt"), twin);
  let present = initiallyPresent;
  for (const name of ["App.vue", "Child.vue", "tsconfig.json"]) {
    fs.copyFileSync(path.join(fixture, `${name}.txt`), path.join(workspace, name));
  }
  if (present) createTwin();
  const [command, ...args] = resolveVizeLaunchCommand(
    undefined,
    process.env.VIZE_LSP_BIN ?? VIZE_BIN,
    { repoRoot: root },
  );
  assert.ok(command);
  const wire = new LspWire(
    command,
    args,
    workspace,
    sourceLspRuntimeEnvironment(root, {
      ...process.env,
      CORSA_PATH: process.env.CORSA_PATH ?? CORSA_BIN,
    }),
  );
  try {
    const workspaceUri = pathToFileURL(workspace).href;
    await wire.request("initialize", {
      processId: process.pid,
      rootUri: workspaceUri,
      capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
      initializationOptions: { lint: false, ecosystem: false, typecheck: true },
      workspaceFolders: [{ uri: workspaceUri, name: "project" }],
    });
    wire.notify("initialized", {});
    const check = async (seen: Set<unknown>) => {
      // Existing packets must never satisfy a fresh same-version publication.
      const publication = await wire.waitFor(
        (message) =>
          !seen.has(message) &&
          message.method === "textDocument/publishDiagnostics" &&
          message.params?.uri === importer &&
          message.params.version === 1,
      );
      assert.deepEqual(publication.params?.diagnostics, present ? [] : [typedDiagnostic]);
      const hover = await wire.request("textDocument/hover", {
        textDocument: { uri: importer },
        position: { line: 2, character: 3 },
      });
      const type = present ? "(amount: any) => any" : "(amount: number) => string";
      assert.deepEqual(hover.result, {
        contents: {
          kind: "markdown",
          value: `\`\`\`typescript\n(alias) const format: ${type}\n\`\`\``,
        },
        range: { start: { line: 2, character: 0 }, end: { line: 2, character: 6 } },
      });
    };
    wire.notify("textDocument/didOpen", {
      textDocument: { uri: importer, version: 1, languageId: "vue", text: source },
    });
    await check(new Set());
    for (let iteration = 0; iteration < 2; iteration++) {
      const seen = new Set(wire.messages);
      present = !present;
      if (present) createTwin();
      else fs.unlinkSync(twin);
      wire.notify("workspace/didChangeWatchedFiles", {
        changes: [{ uri: pathToFileURL(twin).href, type: present ? 1 : 3 }],
      });
      await check(seen);
    }
    await wire.finish();
  } finally {
    await wire.stop();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

test("closed JSDoc dependency switches projection on JavaScript twin watches", async () => {
  requireVizeAndCorsaBins();
  for (const extension of ["js", "jsx"]) {
    for (const initiallyPresent of [true, false]) {
      await scenario(extension, initiallyPresent);
    }
  }
});
