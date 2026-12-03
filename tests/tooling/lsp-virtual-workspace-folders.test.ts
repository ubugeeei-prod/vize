import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { LspWire } from "../differential/lsp-wire.ts";
import { resolveVizeLaunchCommand } from "./support/lsp/launch.ts";
import { root } from "./support/lsp/paths.ts";

const source = "<template><section><p>hello</p></section></template>\n";
const formatted = "<template>\n    <section>\n        <p>hello</p>\n    </section>\n</template>\n";

test("virtual workspace folders do not hide a later file workspace's configuration", async () => {
  const [binary] = resolveVizeLaunchCommand(undefined, path.join(root, "target/ci/vize"), {
    required: true,
    repoRoot: root,
  });
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "vize-virtual-folders-")),
  );
  const evidenceDirectory = path.join(root, "target/differential/lsp-virtual-workspace-folders");
  const uri = pathToFileURL(path.join(directory, "App.vue")).href;
  const fileFolder = { uri: pathToFileURL(directory).href, name: "real" };
  const virtualFolder = { uri: "memfs:///virtual", name: "virtual" };
  const config =
    "export default { vue: { formatter: { tabWidth: 4 }, languageServer: { hover: false, formatting: true } } };\n";
  const observations: unknown[] = [];
  const results: unknown[] = [];
  fs.mkdirSync(evidenceDirectory, { recursive: true });
  fs.writeFileSync(path.join(directory, "vite.config.mjs"), config);
  fs.writeFileSync(path.join(directory, "App.vue"), source);
  try {
    for (const scenario of [
      { name: "file-only", rootUri: null, folders: [fileFolder] },
      { name: "virtual-first", rootUri: null, folders: [virtualFolder, fileFolder] },
      { name: "file-first", rootUri: null, folders: [fileFolder, virtualFolder] },
      {
        name: "virtual-root-and-first-folder",
        rootUri: virtualFolder.uri,
        folders: [virtualFolder, fileFolder],
      },
    ]) {
      const wire = new LspWire(binary, ["lsp", "--stdio"], root);
      const replies: unknown[] = [];
      let finished = false;
      try {
        const initialized = await wire.request("initialize", {
          processId: null,
          rootUri: scenario.rootUri,
          workspaceFolders: scenario.folders,
          capabilities: {},
          // Leave editor/hover/formatting unoverridden so the real file config is decisive.
          initializationOptions: { lint: false, typecheck: false, ecosystem: false },
        });
        replies.push(initialized);
        assert.equal(initialized.error, undefined);
        assert(
          initialized.result !== null &&
            typeof initialized.result === "object" &&
            "capabilities" in initialized.result,
        );
        const capabilities = initialized.result.capabilities;
        assert(capabilities !== null && typeof capabilities === "object");
        assert.equal("hoverProvider" in capabilities, false);
        assert("documentFormattingProvider" in capabilities);
        assert.equal(capabilities.documentFormattingProvider, true);
        wire.notify("initialized", {});
        wire.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: "vue", version: 1, text: source },
        });
        const publication = await wire.waitFor(
          (message) =>
            message.method === "textDocument/publishDiagnostics" &&
            message.params?.uri === uri &&
            message.params?.version === 1,
        );
        replies.push(publication);
        assert.deepEqual(publication, {
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri, version: 1, diagnostics: [] },
        });
        const hover = await wire.request("textDocument/hover", {
          textDocument: { uri },
          position: { line: 0, character: 12 },
        });
        replies.push(hover);
        assert.deepEqual(hover, { jsonrpc: "2.0", id: 2, result: null });
        const formatting = await wire.request("textDocument/formatting", {
          textDocument: { uri },
          options: { tabSize: 2, insertSpaces: true },
        });
        replies.push(formatting);
        assert.deepEqual(formatting, {
          jsonrpc: "2.0",
          id: 3,
          result: [
            {
              range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
              newText: formatted,
            },
          ],
        });
        await wire.finish();
        finished = true;
        results.push(replies);
      } finally {
        try {
          if (!finished) await wire.stop();
        } finally {
          observations.push({
            scenario,
            replies,
            wire: wire.observation(),
            messages: wire.messages,
          });
        }
      }
    }
    for (const result of results)
      assert.deepEqual(result, results[0], "full responses must match the file-only control");
    assert.equal(fs.readFileSync(path.join(directory, "vite.config.mjs"), "utf8"), config);
    assert.equal(fs.readFileSync(path.join(directory, "App.vue"), "utf8"), source);
  } finally {
    fs.writeFileSync(
      path.join(evidenceDirectory, "complete-observations.json"),
      JSON.stringify(
        {
          sourceSha: process.env.SOURCE_SHA ?? null,
          binary,
          binarySha256: createHash("sha256").update(fs.readFileSync(binary)).digest("hex"),
          buildReceipt: JSON.parse(fs.readFileSync(binary + ".differential-build.json", "utf8")),
          source,
          config,
          observations,
        },
        null,
        2,
      ) + "\n",
    );
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
