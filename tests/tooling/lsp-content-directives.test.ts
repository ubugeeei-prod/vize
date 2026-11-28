import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isDiagnosticsForUri } from "./support/lsp/assertions.ts";
import { resolveVizeLaunchCommand } from "./support/lsp/launch.ts";
import { root } from "./support/lsp/paths.ts";
import type { LspInitializationOptions } from "./support/lsp/protocol.ts";
import { LspSession } from "./support/lsp/session.ts";
import { writeVueConfigFixture } from "./support/vue-config-fixture.ts";

interface SourceRow {
  file: string;
  path: string;
  bytes: number;
  sha256: string;
}
interface SourceManifest {
  inputs: SourceRow[];
  authored: SourceRow[];
}
interface Scenario {
  id: string;
  config: Record<string, unknown>;
  file: string;
  expectedLsp: unknown;
}
interface References {
  scenarios: Scenario[];
  initializationOptions: LspInitializationOptions;
}
interface Observation {
  id: string;
  config: Record<string, unknown>;
  carrier: { path: string; source: string };
  publications: unknown[];
}

await test("genuine source-built LSP applies exact configured content directives and preserves whole findings", async () => {
  const fixture = path.join(root, "crates/vize_patina/tests/fixtures/issue-8018");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(fixture, "source.json"), "utf8"),
  ) as SourceManifest;
  for (const row of [...manifest.inputs, ...manifest.authored]) {
    const bytes = fs.readFileSync(path.join(fixture, row.file));
    assert.equal(bytes.length, row.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256);
  }
  const reference = JSON.parse(
    fs.readFileSync(path.join(fixture, "references.json"), "utf8"),
  ) as References;
  assert.equal(reference.scenarios.length, 11);
  const binary = path.join(root, "target/ci", process.platform === "win32" ? "vize.exe" : "vize");
  resolveVizeLaunchCommand(undefined, binary, { required: true });
  const artifact = path.join(root, "target/differential/lsp-content-directives.json");
  fs.mkdirSync(path.dirname(artifact), { recursive: true });
  const evidence = {
    schema: "vize.lsp.content-directives.execution",
    manifest,
    initializationOptions: reference.initializationOptions,
    sessions: [] as Observation[],
  };
  const persist = () => fs.writeFileSync(artifact, JSON.stringify(evidence, null, 2) + "\n");
  const previousBinary = process.env.VIZE_LSP_BIN;
  const previousRequired = process.env.VIZE_LSP_REQUIRE_SOURCE_BUILD;
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "vize-lsp-content-directives-"));
  let session: LspSession | undefined;
  try {
    process.env.VIZE_LSP_BIN = binary;
    process.env.VIZE_LSP_REQUIRE_SOURCE_BUILD = "1";
    for (const row of manifest.inputs) {
      // Keep the retired carrier immutable in the source fixture without making
      // it an active project input beside the canonical Vite configuration.
      if (row.path === "vize.config.json") continue;
      fs.copyFileSync(path.join(fixture, row.file), path.join(workspace, row.path));
    }
    assert.equal(fs.existsSync(path.join(workspace, "vize.config.json")), false);
    fs.copyFileSync(
      path.join(fixture, "Controls.vue.fixture"),
      path.join(workspace, "Controls.vue"),
    );
    for (const scenario of reference.scenarios) {
      const configPath = writeVueConfigFixture(workspace, scenario.config);
      session = new LspSession();
      const observation: Observation = {
        id: scenario.id,
        config: scenario.config,
        carrier: { path: path.basename(configPath), source: fs.readFileSync(configPath, "utf8") },
        publications: [],
      };
      evidence.sessions.push(observation);
      persist();
      try {
        await session.initialize(workspace, reference.initializationOptions);
        const text = fs.readFileSync(path.join(workspace, scenario.file), "utf8");
        const uri = pathToFileURL(path.join(workspace, scenario.file)).href;
        for (let version = 1; version <= 3; version++) {
          // Same-length unsaved edits preserve all authored ranges; restore originals.
          const content =
            version === 2 ? text.replace("Saved", "Ready").replace('"notice"', '"ready!"') : text;
          if (version === 1)
            session.notify("textDocument/didOpen", {
              textDocument: { uri, languageId: "vue", version, text: content },
            });
          else
            session.notify("textDocument/didChange", {
              textDocument: { uri, version },
              contentChanges: [{ text: content }],
            });
          const publication: unknown = await session.waitForNotification(
            "textDocument/publishDiagnostics",
            (params) =>
              isDiagnosticsForUri(params, uri) &&
              params.version === version &&
              isDeepStrictEqual(params.diagnostics, scenario.expectedLsp),
          );
          observation.publications.push({
            version,
            content,
            expected: { uri, version, diagnostics: scenario.expectedLsp },
            actual: publication,
          });
          persist();
          assert.deepEqual(
            publication,
            { uri, version, diagnostics: scenario.expectedLsp },
            scenario.id,
          );
        }
      } finally {
        try {
          await session.shutdown();
        } finally {
          session = undefined;
        }
      }
    }
    for (const row of manifest.inputs) {
      if (row.path === "vize.config.json") continue;
      assert.equal(
        createHash("sha256")
          .update(fs.readFileSync(path.join(workspace, row.path)))
          .digest("hex"),
        row.sha256,
      );
    }
  } finally {
    try {
      await session?.shutdown();
    } finally {
      try {
        persist();
      } finally {
        if (previousBinary === undefined) delete process.env.VIZE_LSP_BIN;
        else process.env.VIZE_LSP_BIN = previousBinary;
        if (previousRequired === undefined) delete process.env.VIZE_LSP_REQUIRE_SOURCE_BUILD;
        else process.env.VIZE_LSP_REQUIRE_SOURCE_BUILD = previousRequired;
        fs.rmSync(workspace, { recursive: true, force: true });
      }
    }
  }
});
