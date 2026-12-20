// Run the public launcher with an unsaved document distinct from its disk source.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LspPeer } from "../../../../benchmarks/scripts/lsp-vs-volar-wire.ts";

const valid =
  '<script setup lang="ts">\nconst control: number = 123;\n</script>\n<template>{{ control }}</template>\n';
const broken = valid.replace("123", '"bad"');
const binding = { start: { line: 1, character: 6 }, end: { line: 1, character: 13 } };
const mismatch = {
  code: 2322,
  severity: 1,
  source: "vize/types",
  range: binding,
  message: "Type 'string' is not assignable to type 'number'.",
};
type Publish = {
  uri: string;
  version: number;
  diagnostics: { code: string | number; source: string; severity: number }[];
};

export async function checkEditor(
  cli: string,
  file: string,
  runtime: string,
  available: boolean,
  save: (evidence: unknown) => void,
) {
  const project = realpathSync(path.dirname(file));
  const rootUri = pathToFileURL(project).href;
  const uri = pathToFileURL(realpathSync(file)).href;
  const disk = readFileSync(file, "utf8");
  assert.notEqual(disk, valid);
  assert.notEqual(disk, broken);
  const child = spawn(process.execPath, [cli, "lsp"], {
    cwd: project,
    env: { ...process.env, CORSA_PATH: runtime },
  });
  const peer = new LspPeer(child, "public Vize LSP");
  const closed = once(child, "close");
  const packets: Publish[] = [];
  const navigation: unknown[] = [];
  let receive: ((message: Publish) => void) | undefined;
  peer.onNotification("textDocument/publishDiagnostics", (message: Publish) => {
    packets.push(message);
    if (message.uri === uri) receive?.(message);
  });
  function publish(version: number, text: string) {
    return new Promise<Publish>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Missing diagnostics for version " + version)),
        60000,
      );
      receive = (message) => {
        if (message.version !== version) return;
        clearTimeout(timeout);
        receive = undefined;
        resolve(message);
      };
      if (version === 1)
        peer.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: "vue", version, text },
        });
      else
        peer.notify("textDocument/didChange", {
          textDocument: { uri, version },
          contentChanges: [{ text }],
        });
    });
  }
  try {
    await peer.request("initialize", {
      processId: process.pid,
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: "checker" }],
      capabilities: { textDocument: { publishDiagnostics: { versionSupport: true } } },
      initializationOptions: { lint: false, typecheck: true, editor: true, ecosystem: false },
    });
    peer.notify("initialized", {});
    for (const [index, text] of [broken, valid, broken].entries()) {
      const version = index + 1;
      const message = await publish(version, text);
      if (!available) {
        assert.deepEqual(
          message.diagnostics.map(({ code, source, severity }) => ({ code, source, severity })),
          [{ code: "typecheck-unavailable", source: "vize/types", severity: 4 }],
        );
        break;
      }
      assert.deepEqual(message.diagnostics, text === broken ? [mismatch] : []);
      const target = { textDocument: { uri }, position: { line: 3, character: 15 } };
      const definition = await peer.request("textDocument/definition", target);
      const hover = await peer.request("textDocument/hover", target);
      navigation.push({ version, definition, hover });
      assert.deepEqual(definition, { uri, range: binding });
      assert.deepEqual(hover, {
        contents: { kind: "markdown", value: "```typescript\nconst control: number\n```" },
        range: { start: { line: 3, character: 13 }, end: { line: 3, character: 20 } },
      });
    }
    await peer.request("shutdown", null);
    peer.notify("exit", null);
    child.stdin.end();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("LSP did not close after exit")), 10000);
    });
    const [code] = await Promise.race([closed, deadline]).finally(() => clearTimeout(timeout));
    assert.equal(code, 0, peer.stderr);
    assert.equal(readFileSync(file, "utf8"), disk);
  } finally {
    save({
      runtime,
      available,
      uri,
      valid,
      broken,
      disk,
      packets,
      navigation,
      stderr: peer.stderr,
    });
    if (child.exitCode === null) child.kill();
  }
}
