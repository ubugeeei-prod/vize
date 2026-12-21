import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expectedBuildIdentity, validateBuildReceipt } from "./build-receipt.ts";
import { assertExactRows, sha256 } from "./harness.mjs";
import {
  initializeCapabilities,
  fixtureLanguageId,
  loadLspManifest,
  lspFixtureInventory,
  NATIVE_REASON,
} from "./lsp-manifest.ts";
import {
  inspectLspObservation,
  validateCapturedLspReport,
  validateLspReport,
} from "./lsp-report.ts";
import { LspWire } from "./lsp-wire.ts";
import { lspWorkspace, observeLspWorkspace } from "./lsp-workspace.ts";
import { materializeLspSymlinks, observeLspSymlinks } from "./lsp-symlinks.ts";
import { sourceSessionUnsupportedLegacy } from "./lsp-source-sessions.ts";
import {
  historicalLspRuntimeEnvironment,
  sourceLspRuntimeEnvironment,
} from "../tooling/support/lsp/runtime-environment.ts";
import {
  COMPLETION_RESOLVE_IDS,
  completionNativeProducer,
  prepareCompletionNativeWitness,
  type CompletionNativeProducer,
} from "./lsp-completion-native-witness.ts";
import {
  errorText,
  hasCapabilities,
  type LspFixture,
  type LspRow,
  type LspReport,
  type BuildIdentity,
  type BuildReceipt,
} from "./lsp-types.ts";

export { loadLspManifest, lspFixtureInventory, validateLspReport };

async function runLspCase(
  fixture: LspFixture,
  binaryPath: string | undefined,
  binaryFailure?: string,
  repoRoot?: string,
  build?: BuildIdentity,
): Promise<LspRow> {
  const row: LspRow = {
    id: fixture.id,
    legacy: { state: "failed", verdict: "failed", comparator: "complete-jsonrpc-response" },
    native: { state: "unsupported", reason: NATIVE_REASON },
    comparison: { state: "not-compared", reason: NATIVE_REASON },
  };
  if (fixture.data.sourceSession) {
    row.legacy = sourceSessionUnsupportedLegacy(fixture.data.sourceSession);
    return row;
  }
  let workspace;
  let wire;
  let nativeWitness: ReturnType<typeof prepareCompletionNativeWitness>;
  try {
    const active = lspWorkspace(fixture);
    row.legacy.workspace = { mapping: active.mapping };
    if (binaryFailure) throw new Error(binaryFailure);
    assert(typeof binaryPath === "string");
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), "vize-differential-lsp-"));
    for (const file of active.files) {
      const destination = path.join(workspace, file.runtimePath);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, file.bytes);
    }
    workspace = fs.realpathSync(workspace);
    if (active.mapping.symlinks !== undefined)
      row.legacy.workspace.symlinkWorkspaceUri = pathToFileURL(workspace).href;
    materializeLspSymlinks(workspace, active.mapping.symlinks);
    if (active.mapping.symlinks !== undefined)
      row.legacy.workspace.symlinksBefore = observeLspSymlinks(workspace, active.mapping.symlinks);
    row.legacy.workspace.before = observeLspWorkspace(workspace, active.mapping);
    const workspaceUri = pathToFileURL(workspace).href;
    const entryUri = pathToFileURL(path.join(workspace, fixture.entry)).href;
    let producer: CompletionNativeProducer | undefined;
    if (COMPLETION_RESOLVE_IDS.some((id) => id === fixture.id)) {
      assert(repoRoot && build);
      producer = completionNativeProducer(repoRoot);
      nativeWitness = prepareCompletionNativeWitness(fixture, repoRoot, build, producer);
    }
    // The original event hover includes the 7.0.2 Markdown separator.
    const runtime =
      fixture.id === "lsp/regression/component-api-hover"
        ? historicalLspRuntimeEnvironment
        : sourceLspRuntimeEnvironment;
    wire = new LspWire(
      binaryPath,
      ["lsp"],
      workspace,
      nativeWitness?.environment ?? (repoRoot ? runtime(repoRoot) : undefined),
    );
    nativeWitness?.bindSourceCli(wire.child.pid);
    const initialized = await wire.request("initialize", {
      processId: process.pid,
      rootUri: workspaceUri,
      capabilities: initializeCapabilities(fixture),
      initializationOptions: fixture.initializationOptions,
      workspaceFolders: [{ uri: workspaceUri, name: path.basename(workspace) }],
    });
    assert(hasCapabilities(initialized), "initialization must succeed");
    wire.notify("initialized", {});
    if (fixture.data.openDocument !== false) {
      wire.notify("textDocument/didOpen", {
        textDocument: {
          uri: entryUri,
          languageId: fixtureLanguageId(fixture.data),
          version: fixture.data.documentVersion,
          text: fixture.files
            .find((file) => file.runtimePath === fixture.entry)
            ?.bytes.toString("utf8"),
        },
      });
      await wire.waitFor(
        (message) =>
          message.method === "textDocument/publishDiagnostics" &&
          message.params?.uri === entryUri &&
          message.params?.version === fixture.data.documentVersion &&
          Array.isArray(message.params?.diagnostics),
      );
    }
    for (const request of fixture.requests) {
      await wire.request(request.method ?? fixture.data.method, {
        ...((request.method ?? fixture.data.method) === "workspace/symbol"
          ? {}
          : { textDocument: { uri: entryUri } }),
        ...request.params,
      });
    }
    await wire.finish();
    if (active.mapping.symlinks !== undefined)
      row.legacy.workspace.symlinksAfter = observeLspSymlinks(workspace, active.mapping.symlinks);
    row.legacy.workspace.after = observeLspWorkspace(workspace, active.mapping);
    row.legacy.observation = { ...wire.observation(), workspaceUri };
    if (nativeWitness) row.legacy.observation.nativeCompletionWitness = nativeWitness.capture();
    for (const stream of ["client", "server"] as const) {
      row.legacy.observation[`${stream}WireSha256`] = sha256(
        Buffer.from(row.legacy.observation[`${stream}WireBase64`], "base64"),
      );
    }
    row.legacy.responses = inspectLspObservation(
      fixture,
      row.legacy.observation,
      producer && build ? { build, producer } : undefined,
    );
    row.legacy.state = "completed";
    row.legacy.verdict = row.legacy.responses.every((response) => response.state === "equal")
      ? "matched-reference"
      : "baseline-drift";
  } catch (error) {
    row.legacy.error = errorText(error);
  } finally {
    if (wire) {
      await wire.stop().catch((error) => {
        row.legacy.state = "failed";
        row.legacy.verdict = "failed";
        row.legacy.error = error.message;
      });
      if (!row.legacy.observation) row.legacy.observation = wire.observation();
      if (nativeWitness && !row.legacy.observation.nativeCompletionWitness) {
        try {
          row.legacy.observation.nativeCompletionWitness = nativeWitness.capture();
        } catch (error) {
          row.legacy.error = errorText(error);
        }
      }
    }
    nativeWitness?.cleanup();
    if (workspace) fs.rmSync(workspace, { recursive: true, force: true });
  }
  return row;
}

export async function runLspPack({
  manifestPath,
  binaryPath,
  sourceRevision,
  repoRoot,
  capture,
}: {
  manifestPath: string;
  binaryPath?: string;
  sourceRevision: string;
  repoRoot?: string;
  capture?: (report: Readonly<LspReport>) => void;
}): Promise<LspReport> {
  const loaded = loadLspManifest(manifestPath);
  assert.match(sourceRevision, /^[a-f0-9]{40}$/);
  const report: LspReport = {
    schema: "vize.differential.result",
    version: 1,
    product: "lsp",
    sourceRevision,
    manifestSha256: loaded.manifestSha256,
    argv: ["lsp"],
    buildReceipt: null,
    binary: null,
    rows: [],
    summary: {
      plannedCases: loaded.cases.length,
      legacyMatches: 0,
      legacyFailures: 0,
      legacyUnsupported: 0,
      baselineDrift: 0,
      nativeUnsupported: loaded.cases.length,
      pairedComparisons: 0,
      nativeHandled: 0,
      nativeEquivalent: 0,
    },
  };
  let build: BuildIdentity = { sourceRevision };
  let binaryFailure;
  try {
    assert(typeof binaryPath === "string", "explicit source-built executable required");
    assert(path.isAbsolute(binaryPath), "absolute executable path required; no PATH fallback");
    assert(fs.statSync(binaryPath).isFile(), "executable must be a file");
    fs.accessSync(binaryPath, fs.constants.X_OK);
    assert(typeof repoRoot === "string", "source checkout is required");
    const observedBuild = expectedBuildIdentity(repoRoot);
    build = observedBuild;
    assert.equal(build.sourceRevision, sourceRevision, "checkout changed before LSP execution");
    assert.equal(
      fs.realpathSync(binaryPath),
      fs.realpathSync(path.join(repoRoot, observedBuild.binaryPath)),
    );
    const receipt = JSON.parse(
      fs.readFileSync(`${binaryPath}.differential-build.json`, "utf8"),
    ) as BuildReceipt;
    validateBuildReceipt(receipt, observedBuild);
    const version = spawnSync(binaryPath, ["--version"], { timeout: 30_000 });
    report.binaryProbe = {
      exitStatus: version.status,
      signal: version.signal,
      stdoutBase64: version.stdout?.toString("base64") ?? "",
      stderrBase64: version.stderr?.toString("base64") ?? "",
      processError: version.error?.message ?? null,
    };
    assert.equal(version.status, 0, "source-built executable version probe must succeed");
    assert.equal(version.signal, null);
    assert.equal(version.error, undefined);
    assert.equal(version.stdout.toString().trim(), build.cliVersion);
    report.buildReceipt = receipt;
    report.binary = {
      path: observedBuild.binaryPath,
      sha256: observedBuild.binarySha256,
      version: observedBuild.cliVersion,
    };
  } catch (error) {
    binaryFailure = errorText(error);
  }
  for (const fixture of loaded.cases) {
    report.rows.push(await runLspCase(fixture, binaryPath, binaryFailure, repoRoot, build));
  }
  assertExactRows(loaded, report.rows);
  report.summary = {
    plannedCases: loaded.cases.length,
    legacyMatches: report.rows.filter((row) => row.legacy.verdict === "matched-reference").length,
    legacyFailures: report.rows.filter((row) => row.legacy.state === "failed").length,
    legacyUnsupported: report.rows.filter((row) => row.legacy.state === "unsupported").length,
    baselineDrift: report.rows.filter((row) => row.legacy.verdict === "baseline-drift").length,
    nativeUnsupported: loaded.cases.length,
    pairedComparisons: 0,
    nativeHandled: 0,
    nativeEquivalent: 0,
  };
  validateCapturedLspReport(loaded, report, build, capture);
  return report;
}
