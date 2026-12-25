import { workspaceTaskSteps } from "../../.x/config/vite-plus/task-plan.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  createPackagedHostEnvironment,
  createPackagedHostInstallArgs,
  createPackagedHostLaunchArgs,
  createRealHostEnvironment,
  resolveInstalledExtensionPath,
  runPackagedExtensionHost,
  runVSCodeCommandWithTimeout,
} from "../../language_tools/editors/vscode/test/packaged-host-contract.mjs";
import { prepareRealVueWorkspace } from "../../.x/support/compat/editor-e2e/real-vue-workspace.ts";
import { testAndBenchmarkTasks } from "../../.x/config/vite-plus/tasks/test-benchmark.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";

test("packaged VS Code host smoke installs the VSIX before launching its tests", () => {
  const installArgs = createPackagedHostInstallArgs({
    extensionsPath: "/tmp/vize-extensions",
    userDataPath: "/tmp/vize-user-data",
    vsixPath: "/repo/editors/vscode/dist/vize.vsix",
  });
  const launchArgs = createPackagedHostLaunchArgs({
    extensionsPath: "/tmp/vize-extensions",
    extensionTestsPath: "/repo/editors/vscode/test/suite/extension-host-real.cjs",
    installedExtensionPath: "/tmp/vize-extensions/ubugeeei.vize-0.311.0",
    userDataPath: "/tmp/vize-user-data",
    workspacePath: "/repo/editors/vscode/.vscode-test/workspaces/real-vue",
  });

  assert.deepEqual(installArgs, [
    "--install-extension",
    "/repo/editors/vscode/dist/vize.vsix",
    "--force",
    "--extensions-dir=/tmp/vize-extensions",
    "--user-data-dir=/tmp/vize-user-data",
  ]);
  assert.deepEqual(launchArgs, [
    "--no-sandbox",
    "--disable-gpu-sandbox",
    "--disable-extensions",
    "--disable-updates",
    "--disable-workspace-trust",
    "--skip-welcome",
    "--skip-release-notes",
    "--extensions-dir=/tmp/vize-extensions",
    "--user-data-dir=/tmp/vize-user-data",
    "--extensionDevelopmentPath=/tmp/vize-extensions/ubugeeei.vize-0.311.0",
    "--extensionTestsPath=/repo/editors/vscode/test/suite/extension-host-real.cjs",
    "/repo/editors/vscode/.vscode-test/workspaces/real-vue",
  ]);
  assert.equal(launchArgs.includes("--extensionDevelopmentPath=/repo/editors/vscode"), false);
  assert.equal(launchArgs.includes("--disable-extensions"), true);
});

test("packaged VS Code host can retain Restricted Mode for trust acceptance", () => {
  const launchArgs = createPackagedHostLaunchArgs({
    extensionsPath: "/tmp/vize-extensions",
    extensionTestsPath: "/repo/editors/vscode/test/suite/workspace-server-restricted-host.cjs",
    installedExtensionPath: "/tmp/vize-extensions/ubugeeei.vize-0.311.0",
    userDataPath: "/tmp/vize-user-data",
    workspacePath: "/tmp/untrusted-workspace",
    workspaceTrusted: false,
  });

  assert.equal(launchArgs.includes("--disable-workspace-trust"), false);
  assert.ok(launchArgs.includes("/tmp/untrusted-workspace"));
});

test("the real-server fixture workspace turns off the built-in AI code actions", () => {
  // VS Code contributes "Fix"/"Explain" quick fixes of its own to every
  // diagnostic span. The real-server scenario asserts the COMPLETE code-action
  // list the language server answers with (#3457), so the fixture workspace has
  // to keep the workbench's own AI actions out of that list.
  //
  // `chat.disableAIFeatures` only exists from VS Code 1.104, which is below the
  // stable build `@vscode/test-electron` downloads for this harness. It does not
  // constrain the extension's own `engines.vscode` range: this file is a test
  // fixture workspace, never shipped, and older builds ignore unknown keys.
  const settings = JSON.parse(
    readRepoFile(
      "language_tools",
      "editors",
      "vscode",
      "test-fixtures",
      "extension-host",
      "real-vue",
      ".vscode",
      "settings.json",
    ),
  );

  assert.deepEqual(settings, { "chat.disableAIFeatures": true, "vize.enable": false });
});

test("the real-server fixture can preserve a pinned oracle while adding its harness", () => {
  const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-preserved-oracle-"));
  const pinnedPath = path.join(workspacePath, "pinned", "App.vue");
  fs.mkdirSync(path.dirname(pinnedPath), { recursive: true });
  fs.writeFileSync(pinnedPath, "<template>pinned</template>\n");

  try {
    prepareRealVueWorkspace(workspacePath, { preserveExisting: true });

    assert.equal(fs.readFileSync(pinnedPath, "utf8"), "<template>pinned</template>\n");
    assert.ok(fs.existsSync(path.join(workspacePath, "src", "App.vue")));
    assert.ok(fs.existsSync(path.join(workspacePath, ".vscode", "settings.json")));
    assert.ok(fs.existsSync(path.join(workspacePath, "vite.config.mjs")));
    assert.equal(fs.existsSync(path.join(workspacePath, "vize.config.json")), false);
    assert.ok(fs.lstatSync(path.join(workspacePath, "node_modules", "vue")).isSymbolicLink());
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(workspacePath, "tsconfig.json"), "utf-8"))
        .compilerOptions.allowImportingTsExtensions,
      true,
    );
  } finally {
    fs.rmSync(workspacePath, { force: true, recursive: true });
  }
});

test("packaged host resolves exactly one installed Vize extension", () => {
  const extensionsPath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-installed-extension-"));
  try {
    writeManifest(path.join(extensionsPath, "other.extension-1.0.0"), "other", "extension");
    const installedPath = path.join(extensionsPath, "ubugeeei.vize-0.311.0");
    writeManifest(installedPath, "ubugeeei", "vize");

    assert.equal(
      resolveInstalledExtensionPath(extensionsPath, "ubugeeei.vize"),
      fs.realpathSync(installedPath),
    );
    writeManifest(path.join(extensionsPath, "ubugeeei.vize-duplicate"), "ubugeeei", "vize");
    assert.throws(
      () => resolveInstalledExtensionPath(extensionsPath, "ubugeeei.vize"),
      /expected exactly one installed ubugeeei\.vize extension, found 2/,
    );
  } finally {
    fs.rmSync(extensionsPath, { force: true, recursive: true });
  }
});

test("packaged host aborts a stuck VS Code command", async () => {
  let receivedSignal;
  const stuckCommand = (_args, options) => {
    receivedSignal = options.spawn.signal;
    return new Promise((_resolve, reject) => {
      receivedSignal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  };

  await assert.rejects(
    runVSCodeCommandWithTimeout(stuckCommand, ["--version"], {
      environment: {},
      timeoutMs: 5,
      version: "1.107.1",
    }),
    /VS Code command timed out after 5ms/,
  );
  assert.equal(receivedSignal.aborted, true);
});

test("packaged host strips Node-only options from the VS Code app environment", () => {
  assert.deepEqual(
    createPackagedHostEnvironment({
      NODE_OPTIONS: "--disable-warning=DEP0040",
      VIZE_TEST_SERVER_PATH: "/repo/target/ci/vize",
    }),
    { VIZE_TEST_SERVER_PATH: "/repo/target/ci/vize" },
  );
});

test("real host task packages and statically validates the same VSIX that it runs", () => {
  const recipe = workspaceTaskSteps(testAndBenchmarkTasks["test:vscode-extension:host-real"]);
  const commands = recipe.map(({ program, arguments: args }) => [program, ...(args ?? [])]);
  assert.equal(commands[0]?.[1], ".x/commands/editors/vscode/ensure-dependencies.ts");
  assert.ok(recipe.slice(1).every((step) => step.directory === "language_tools/editors/vscode"));
  assert.deepEqual(commands.slice(1), [
    ["node", "../../../.x/commands/editors/vscode/sync-typescript-plugin.ts", "stage"],
    [
      "node",
      "../../../.x/commands/editors/vscode/run-package-bin.ts",
      "@vscode/vsce",
      "vsce",
      "package",
      "--no-dependencies",
      "--out",
      "dist/vize.vsix",
    ],
    [
      "node",
      "../../../.x/commands/editors/vscode/sync-typescript-plugin.ts",
      "inject",
      "dist/vize.vsix",
    ],
    ["rust-script", "../../../.x/commands/editors/vscode/assert-vsix-package.rs", "dist/vize.vsix"],
    ["node", "test/run-extension-host-real.mjs"],
  ]);
});

test("real host runner installs the VSIX and launches the host from the installed copy", async () => {
  const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-packaged-host-"));
  const extensionsPath = path.join(profilePath, "extensions");
  const userDataPath = path.join(profilePath, "user-data");
  const sourceExtensionPath = path.join(root, "language_tools", "editors", "vscode");
  const vsixPath = path.join(profilePath, "vize.vsix");
  fs.mkdirSync(extensionsPath);
  fs.writeFileSync(vsixPath, "");

  try {
    const invocations: { args: string[]; environment: unknown; version: string }[] = [];
    const runCommand = async (
      args: string[],
      options: { spawn: { env: unknown }; version: string },
    ) => {
      invocations.push({ args, environment: options.spawn.env, version: options.version });
      if (args.includes("--install-extension")) {
        writeManifest(path.join(extensionsPath, "ubugeeei.vize-0.311.0"), "ubugeeei", "vize");
      }
      return { stderr: "", stdout: "" };
    };

    const installedExtensionPath = await runPackagedExtensionHost(runCommand, {
      extensionId: "ubugeeei.vize",
      extensionsPath,
      extensionTestsPath: path.join(sourceExtensionPath, "test/suite/extension-host-real.cjs"),
      hostEnvironment: createRealHostEnvironment({
        extensionsPath,
        processEnvironment: { NODE_OPTIONS: "--disable-warning=DEP0040" },
        resultPath: path.join(profilePath, "result.json"),
        serverPath: "/repo/target/ci/vize",
        sourceExtensionPath,
      }),
      hostTimeoutMs: 600_000,
      installEnvironment: {},
      installTimeoutMs: 120_000,
      onOutput: () => {},
      userDataPath,
      vscodeVersion: "1.107.1",
      vsixPath,
      workspacePath: path.join(profilePath, "workspace"),
    });

    assert.equal(invocations.length, 2);
    assert.equal(invocations[0].args[0], "--install-extension");
    assert.equal(invocations[0].args[1], vsixPath);
    assert.equal(invocations[0].version, "1.107.1");
    assert.equal(invocations[1].version, "1.107.1");

    const launchArgs = invocations[1].args;
    assert.equal(
      installedExtensionPath,
      fs.realpathSync(path.join(extensionsPath, "ubugeeei.vize-0.311.0")),
    );
    assert.ok(launchArgs.includes("--disable-extensions"));
    assert.ok(launchArgs.includes(`--extensionDevelopmentPath=${installedExtensionPath}`));
    assert.equal(launchArgs.includes(`--extensionDevelopmentPath=${sourceExtensionPath}`), false);
    // The host commands the completion smoke relies on are gated behind this
    // flag, so it has to reach the launched VS Code app while the Node-only
    // options do not.
    assert.deepEqual(invocations[1].environment, {
      VIZE_TEST_ENABLE_HOST_COMMANDS: "1",
      VIZE_TEST_PACKAGED_EXTENSIONS_DIR: extensionsPath,
      VIZE_TEST_PINNED_CREATE_VUE_RESULT_PATH: path.join(profilePath, "result.json"),
      VIZE_TEST_SERVER_PATH: "/repo/target/ci/vize",
      VIZE_TEST_SOURCE_EXTENSION_PATH: sourceExtensionPath,
    });
  } finally {
    fs.rmSync(profilePath, { force: true, recursive: true });
  }
});

test("real host runner refuses to launch without a packaged VSIX", async () => {
  const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-packaged-host-missing-"));
  const extensionsPath = path.join(profilePath, "extensions");
  fs.mkdirSync(extensionsPath);

  try {
    let launched = false;
    await assert.rejects(
      runPackagedExtensionHost(
        async () => {
          launched = true;
          return { stderr: "", stdout: "" };
        },
        {
          extensionId: "ubugeeei.vize",
          extensionsPath,
          extensionTestsPath: path.join(profilePath, "extension-host-real.cjs"),
          hostEnvironment: {},
          hostTimeoutMs: 1000,
          installEnvironment: {},
          installTimeoutMs: 1000,
          onOutput: () => {},
          userDataPath: path.join(profilePath, "user-data"),
          vscodeVersion: "1.107.1",
          vsixPath: path.join(profilePath, "vize.vsix"),
          workspacePath: path.join(profilePath, "workspace"),
        },
      ),
      /missing packaged VS Code extension/,
    );
    assert.equal(launched, false);
  } finally {
    fs.rmSync(profilePath, { force: true, recursive: true });
  }
});

test("real host runner stops when installing the VSIX fails", async () => {
  const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), "vize-packaged-host-install-"));
  const extensionsPath = path.join(profilePath, "extensions");
  const userDataPath = path.join(profilePath, "user-data");
  const vsixPath = path.join(profilePath, "vize.vsix");
  fs.mkdirSync(extensionsPath);
  fs.writeFileSync(vsixPath, "");

  try {
    const installFailure = new Error("install failed");
    const invocations: string[][] = [];
    let outputCount = 0;

    await assert.rejects(
      runPackagedExtensionHost(
        async (args) => {
          invocations.push(args);
          if (!args.includes("--install-extension")) {
            assert.fail(`unexpected host launch: ${args.join(" ")}`);
          }
          throw installFailure;
        },
        {
          extensionId: "ubugeeei.vize",
          extensionsPath,
          extensionTestsPath: path.join(profilePath, "extension-host-real.cjs"),
          hostEnvironment: {},
          hostTimeoutMs: 1000,
          installEnvironment: {},
          installTimeoutMs: 1000,
          onOutput: () => {
            outputCount += 1;
          },
          userDataPath,
          vscodeVersion: "1.107.1",
          vsixPath,
          workspacePath: path.join(profilePath, "workspace"),
        },
      ),
      (error) => {
        assert.strictEqual(error, installFailure);
        return true;
      },
    );

    assert.equal(outputCount, 0);
    assert.deepEqual(invocations, [
      createPackagedHostInstallArgs({
        extensionsPath,
        userDataPath,
        vsixPath,
      }),
    ]);
  } finally {
    fs.rmSync(profilePath, { force: true, recursive: true });
  }
});

function writeManifest(directory: string, publisher: string, name: string): void {
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({ name, publisher }));
}
