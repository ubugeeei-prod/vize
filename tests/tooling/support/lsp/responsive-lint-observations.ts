import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readPinnedArtifact, sha256 } from "../../../differential/harness.mjs";
import { workspace } from "../upstream/vue-language-tools.ts";
import { isDiagnosticsForUri } from "./assertions.ts";
import { root } from "./paths.ts";
import type { PublishDiagnosticsParams } from "./protocol.ts";
import { LspSession } from "./session.ts";
import type { BoundLspSession, PublishedSessionBinding } from "./session-process.ts";
import { NativeDiagnosticsGate } from "./responsive-lint-native-gate.ts";
import { vueConfigFixtureSource, writeVueConfigFixture } from "../vue-config-fixture.ts";

const fixtureRoot = path.join(
  root,
  "tests/_fixtures/differential/lsp-regressions/responsive-lint-diagnostics-8002",
);
const corpus = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "case.json"), "utf8"));
const files = new Map<string, Buffer>(
  [...corpus.originalFiles, ...corpus.authoredFiles].map(
    (pin: { path: string; sha256: string }) => [pin.path, readPinnedArtifact(fixtureRoot, pin)],
  ),
);
const original = files.get(corpus.originalSource)!.toString("utf8");
const removed = original.replace(' alt=""', "");
assert.notEqual(removed, original);
const sourceHash = sha256(files.get(corpus.originalSource)!);

function wait(session: LspSession, uri: string, version: number | undefined) {
  return session.waitForNotification(
    "textDocument/publishDiagnostics",
    (params) => isDiagnosticsForUri(params, uri) && params.version === version,
    15_000,
  ) as Promise<PublishDiagnosticsParams>;
}

function change(session: LspSession, uri: string, version: number, text: string) {
  session.notify("textDocument/didChange", {
    textDocument: { uri, version },
    contentChanges: [{ text }],
  });
}

function alt(params: PublishDiagnosticsParams): boolean {
  return params.diagnostics.some((diagnostic) => diagnostic.code === "a11y/alt-text");
}

async function run(
  typecheck: boolean,
  corsaPath: string,
  published?: {
    binding: BoundLspSession & { published: PublishedSessionBinding };
    failureRoot: string;
  },
) {
  const directory = workspace(`responsive-lint-${typecheck}-`);
  const file = path.join(directory, "src/App.vue");
  const uri = pathToFileURL(file).href;
  let session: LspSession | undefined;
  let gate: NativeDiagnosticsGate | undefined;
  const gates: NativeDiagnosticsGate[] = [];
  let initialization: unknown;
  const notifications: { elapsedMs: number; params: unknown }[] = [];
  const originalConfig = files.get(corpus.originalConfig)!;
  const configCarrier = {
    path: "vite.config.mjs",
    original: originalConfig.toString("utf8"),
    originalSha256: sha256(originalConfig),
    source: vueConfigFixtureSource(originalConfig),
  };
  const rows: {
    version: number;
    source: string;
    early: PublishDiagnosticsParams;
    elapsedMs: number;
    terminal: PublishDiagnosticsParams;
  }[] = [];
  let started = performance.now();
  try {
    if (published) assert.equal(published.binding.published?.authority, "published-release");
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, files.get(corpus.originalSource)!);
    writeVueConfigFixture(directory, originalConfig);
    fs.writeFileSync(path.join(directory, "tsconfig.json"), files.get(corpus.runtimeConfig)!);
    session = new LspSession(published?.binding);
    session.notificationObservers.push((method, params) => {
      if (method === "textDocument/publishDiagnostics" && isDiagnosticsForUri(params, uri)) {
        notifications.push({ elapsedMs: performance.now() - started, params });
      }
    });
    initialization = await session.initialize(directory, { lint: true, typecheck, editor: true });
    session.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "vue", version: 1, text: original },
    });
    const initial = await wait(session, uri, 1);
    assert.equal(alt(initial), false);
    for (let cycle = 0; cycle < 3; cycle++) {
      if (typecheck) {
        gate = new NativeDiagnosticsGate(session.processId, fs.realpathSync(corsaPath));
        gates.push(gate);
        await gate.stop();
      }
      const version = cycle * 2 + 2;
      const before = notifications.length;
      started = performance.now();
      change(session, uri, version, removed);
      const early = await wait(session, uri, version);
      const elapsedMs = performance.now() - started;
      assert.equal(alt(early), true);
      if (typecheck) {
        gate!.assertStopped();
        assert.deepEqual(
          notifications.slice(before).map(({ params }) => params),
          [early],
          "exact current-version feedback arrives while native remains stopped",
        );
      }
      started = performance.now();
      change(session, uri, version + 1, original);
      const repaired = await wait(session, uri, version + 1);
      const repairElapsedMs = performance.now() - started;
      assert.equal(
        alt(repaired),
        false,
        "repair must clear lint while the previous native pass remains gated",
      );
      if (typecheck) {
        gate!.assertStopped();
        gate!.resume();
      }
      const terminal: typeof repaired = typecheck
        ? await wait(session, uri, version + 1)
        : repaired;
      assert.equal(alt(terminal), false);
      assert.deepEqual(terminal.diagnostics, initial.diagnostics, "full restored original result");
      if (typecheck)
        assert.deepEqual(
          notifications.slice(before).map(({ params }) => params),
          [early, repaired, terminal],
          "exactly one partial per edit and one latest complete; no superseded native result",
        );
      rows.push({ version, source: removed, early, elapsedMs, terminal });
      rows.push({
        version: version + 1,
        source: original,
        early: repaired,
        elapsedMs: repairElapsedMs,
        terminal,
      });
    }
    // Authored positive: a real TS2322 must arrive in the second publication.
    if (typecheck) {
      const typed = files.get(corpus.positiveNativeControl.source)!.toString("utf8");
      const expected = JSON.parse(
        files.get(corpus.positiveNativeControl.expected)!.toString("utf8"),
      );
      gate = new NativeDiagnosticsGate(session.processId, fs.realpathSync(corsaPath));
      gates.push(gate);
      await gate.stop();
      started = performance.now();
      const before = notifications.length;
      change(session, uri, 8, typed);
      const early = await wait(session, uri, 8);
      const typeEarlyElapsedMs = performance.now() - started;
      gate.assertStopped();
      assert.deepEqual(
        early,
        { uri, version: 8, diagnostics: expected.early },
        "whole authored early packet",
      );
      gate.resume();
      const terminal = await wait(session, uri, 8);
      assert.deepEqual(
        terminal,
        { uri, version: 8, diagnostics: expected.terminal },
        "entire independently authored native packet must merge",
      );
      assert.deepEqual(
        notifications.slice(before).map(({ params }) => params),
        [early, terminal],
        "positive native control retains both entire same-version packets",
      );
      rows.push({
        version: 8,
        source: typed,
        early,
        elapsedMs: typeEarlyElapsedMs,
        terminal,
      });
    }
    assert.deepEqual(fs.readFileSync(file), files.get(corpus.originalSource)!);
    assert.equal(
      fs.readFileSync(path.join(directory, configCarrier.path), "utf8"),
      configCarrier.source,
    );
    return {
      configCarrier,
      initialization,
      initial,
      uri,
      rows,
      notifications,
      gates: gates.map(({ lives, signals }) => ({ lives, signals })),
      runtime: {
        vue: JSON.parse(
          fs.readFileSync(
            createRequire(path.join(directory, "package.json")).resolve("vue/package.json"),
            "utf8",
          ),
        ),
        native: {
          executable: fs.realpathSync(corsaPath),
          sha256: sha256(fs.readFileSync(corsaPath)),
          manifest: JSON.parse(
            fs.readFileSync(
              path.join(path.dirname(path.dirname(fs.realpathSync(corsaPath))), "package.json"),
              "utf8",
            ),
          ),
        },
      },
      stderr: session.stderrText,
    };
  } catch (failure) {
    const output = path.join(
      published?.failureRoot ?? path.join(root, "target/differential"),
      `responsive-lint-diagnostics-8002-${typecheck}-failure.json`,
    );
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(
      output,
      JSON.stringify(
        {
          sourceHash,
          configCarrier,
          initialization,
          uri,
          rows,
          notifications,
          gates: gates.map(({ lives, signals }) => ({ lives, signals })),
          stderr: session?.stderrText,
          failure: failure instanceof Error ? failure.stack : String(failure),
        },
        null,
        2,
      ),
    );
    throw failure;
  } finally {
    try {
      gate?.resume();
    } finally {
      try {
        await session?.shutdown();
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    }
  }
}

export { corpus, sourceHash, run };
