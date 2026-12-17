import * as fs from "fs";
import * as path from "path";

/** Run npm bin scripts directly: Windows .cmd and pnpm shims need no shell. */
export function serverInvocation(serverPath: string, env: NodeJS.ProcessEnv = process.env) {
  const descriptor = fs.openSync(serverPath, "r");
  const prefix = Buffer.alloc(160);
  let length: number;
  try {
    length = fs.readSync(descriptor, prefix, 0, prefix.length, 0);
  } finally {
    fs.closeSync(descriptor);
  }
  const nodeScript =
    /\.[cm]?js$/i.test(serverPath) ||
    /^#![^\r\n]*\bnode(?:\s|$)/.test(prefix.subarray(0, length).toString("utf8"));
  return nodeScript
    ? {
        command: process.execPath,
        args: [serverPath],
        env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      }
    : { command: serverPath, args: [] as string[], env };
}

/** The language server executable shipped beside `vize`. */
export function languageServerName(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? "vize-lsp.exe" : "vize-lsp";
}

/**
 * The `vize-lsp` beside a native `vize`, which the editor starts directly so
 * no `vize lsp` process sits in between. Older releases have none, and an npm
 * `bin` script runs the server in its own runtime, so both keep `vize lsp`.
 */
export function languageServerPath(
  serverPath: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  let resolved: string;
  try {
    resolved = fs.realpathSync(serverPath);
  } catch {
    return undefined;
  }
  const server = path.join(path.dirname(resolved), languageServerName(platform));
  return fs.statSync(server, { throwIfNoEntry: false })?.isFile() ? server : undefined;
}
