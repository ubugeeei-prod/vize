#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runVSCodeCommand } from "@vscode/test-electron";

import {
  prepareRealVueWorkspace,
  resolveRealServerPath,
} from "../../../../.x/support/compat/editor-e2e/real-vue-workspace.ts";
import {
  createVueTypecheckAppPath,
  materializeCreateVueTypecheckSource,
} from "../../../../tests/_helpers/create-vue-typecheck-patch.ts";
import { withPinnedFixtureWorkspace } from "../../../../tests/_helpers/realworld-patch.ts";
import { createRealHostEnvironment, runPackagedExtensionHost } from "./packaged-host-contract.mjs";
import { readPinnedCreateVueHostResult } from "./pinned-create-vue-host-result.ts";
import { runTsxHostScenarios } from "./run-tsx-host-scenarios.mjs";
import { runExistingConfigHostScenarios } from "./run-existing-config-host-real.mjs";
import { retainRealHostFailure } from "./real-host-failure.ts";
import { prepareScenarioContracts } from "./prepare-scenario-contracts.ts";

const sourceExtensionPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testDataPath = path.join(sourceExtensionPath, ".vscode-test", "host-smoke-real");
const extensionTestsPath = path.join(
  sourceExtensionPath,
  "test",
  "suite",
  "extension-host-real.cjs",
);
const hostTimeoutMs = 600_000;
const vsixPath = path.join(sourceExtensionPath, "dist", "vize.vsix");
const vscodeVersion = process.env.VIZE_TEST_VSCODE_VERSION ?? "1.107.1";

const serverPath = resolveRealServerPath();
await runExistingConfigHostScenarios(runVSCodeCommand, {
  onOutput: writeCommandOutput,
  serverPath,
  sourceExtensionPath,
  vscodeVersion,
  vsixPath,
});
await runTsxHostScenarios(runVSCodeCommand, {
  onOutput: writeCommandOutput,
  serverPath,
  sourceExtensionPath,
  vscodeVersion,
  vsixPath,
});

fs.rmSync(testDataPath, { force: true, recursive: true });
await withPinnedFixtureWorkspace(
  {
    fixtureId: "create-vue",
    includePaths: [createVueTypecheckAppPath],
    outsideRepository: true,
  },
  async (fixture) => {
    materializeCreateVueTypecheckSource(fixture);
    prepareRealVueWorkspace(fixture.workspaceDir, { preserveExisting: true });
    prepareScenarioContracts(fixture.workspaceDir);
    fixture.write(
      "tsconfig.json",
      `${JSON.stringify(
        {
          compilerOptions: {
            allowImportingTsExtensions: true,
            module: "ESNext",
            moduleResolution: "bundler",
            noEmit: true,
            strict: true,
            target: "ES2022",
          },
          include: ["src/**/*", "template/bare/typescript/src/**/*.vue"],
        },
        null,
        2,
      )}\n`,
    );

    // macOS caps AF_UNIX socket paths at 104 bytes, and VS Code creates its
    // singleton socket inside the user-data directory. Deep checkouts overflow
    // the default location, so keep user data in a short temporary directory.
    const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-host-real-"));
    const extensionsPath = path.join(profilePath, "extensions");
    const resultPath = path.join(profilePath, "pinned-create-vue-host-result.json");
    const userDataPath = path.join(profilePath, "user-data");

    try {
      await runPackagedExtensionHost(runVSCodeCommand, {
        extensionId: "ubugeeei.vize",
        extensionsPath,
        extensionTestsPath,
        hostEnvironment: createRealHostEnvironment({
          extensionsPath,
          processEnvironment: {
            ...process.env,
            VIZE_LSP_LOG_FILE: path.join(fixture.workspaceDir, ".vize/lsp.log"),
          },
          resultPath,
          serverPath,
          sourceExtensionPath,
        }),
        hostTimeoutMs,
        installEnvironment: process.env,
        installTimeoutMs: 120_000,
        onOutput: writeCommandOutput,
        userDataPath,
        vscodeVersion,
        vsixPath,
        workspacePath: fixture.workspaceDir,
      });
      readPinnedCreateVueHostResult(resultPath, serverPath);
      const artifactDirectory = process.env.VIZE_REAL_HOST_ARTIFACT_DIR;
      if (artifactDirectory) {
        const destination = path.resolve(artifactDirectory);
        fs.mkdirSync(destination, { recursive: true });
        // Preserve the complete verified public result and controlled native
        // evidence byte for byte before either temporary directory is cleaned.
        for (const [input, output] of [
          [resultPath, "host-result.json"],
          [path.join(fixture.workspaceDir, ".vize/lsp.log"), "native.log"],
          [
            path.join(fixture.workspaceDir, "node_modules/.vize/rich-hover.json"),
            "rich-hover.json",
          ],
        ]) {
          fs.copyFileSync(input, path.join(destination, output));
        }
      }
    } catch (error) {
      try {
        retainRealHostFailure(fixture.workspaceDir, path.join(testDataPath, "failure"), error);
      } catch (retentionError) {
        console.error("Could not retain the real host failure:", retentionError);
      }
      throw error;
    } finally {
      fs.rmSync(profilePath, { force: true, recursive: true });
    }
  },
);

function writeCommandOutput({ stderr, stdout }) {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
}
