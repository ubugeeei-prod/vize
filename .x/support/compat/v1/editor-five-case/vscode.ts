import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  checkout,
  inEditor,
  run,
  type EditorFile,
  type EditorWindow,
  type Ended,
} from "./window.ts";

const HOST_TIMEOUT_MS = 480_000;

type Contract = {
  createPackagedHostInstallArgs(options: object): string[];
  createPackagedHostLaunchArgs(options: object): string[];
  resolveInstalledExtensionPath(extensions: string, id: string): string;
};

/** What the extension's recommended profile writes, and the server to run. */
function writeSettings(app: string, server: string) {
  mkdirSync(path.join(app, ".vscode"), { recursive: true });
  writeFileSync(
    path.join(app, ".vscode/settings.json"),
    JSON.stringify({
      "vize.enable": true,
      "vize.lint.enable": true,
      "vize.typecheck.enable": true,
      "vize.editor.enable": true,
      "vize.ecosystem.enable": true,
      "vize.serverPath": server,
    }),
  );
}

/** Opens one application in VS Code with only the packaged extension, and plays the files. */
export async function playInVsCode(
  server: string,
  app: string,
  files: EditorFile[],
  [vsix]: string[],
): Promise<EditorWindow> {
  const code = process.env.CODE_EXE;
  assert.ok(code, "CODE_EXE names the VS Code to run");
  assert.ok(vsix, "the packaged extension");
  const contract = (await import(
    path.join(checkout, "language_tools/editors/vscode/test/packaged-host-contract.mjs")
  )) as Contract;
  return inEditor(server, files, async ({ at, env }): Promise<Ended> => {
    writeSettings(app, at("bin/vize"));
    const directories = { extensionsPath: at("extensions"), userDataPath: at("user") };
    // The command line of the same VS Code installs the packaged extension.
    const installed = await run(
      path.join(path.dirname(code), "bin/code"),
      contract.createPackagedHostInstallArgs({ ...directories, vsixPath: path.resolve(vsix) }),
      { env, timeout: 120_000 },
    );
    if (installed.status !== 0 || !existsSync(directories.extensionsPath)) return installed;
    const args = contract.createPackagedHostLaunchArgs({
      ...directories,
      extensionTestsPath: path.join(import.meta.dirname, "vscode-suite.cjs"),
      installedExtensionPath: contract.resolveInstalledExtensionPath(
        directories.extensionsPath,
        "ubugeeei.vize",
      ),
      workspacePath: app,
    });
    // VS Code needs a display; a Linux runner has none of its own.
    const headless = process.platform === "linux" && !process.env.DISPLAY;
    return run(
      headless ? "xvfb-run" : code,
      headless ? ["--auto-servernum", code, ...args] : args,
      { env, timeout: HOST_TIMEOUT_MS },
    );
  });
}
