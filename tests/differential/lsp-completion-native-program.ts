// Keep the named platform program beside the copied transparent observer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function stageCompletionNativePrograms(directory: string) {
  const proxy = path.join(directory, "native-proxy.cjs");
  for (const [source, destination] of [
    ["lsp-completion-native-proxy.cjs", "native-proxy.cjs"],
    ["lsp-completion-native-parent.ps1", "lsp-completion-native-parent.ps1"],
  ]) {
    fs.copyFileSync(
      fileURLToPath(new URL(source, import.meta.url)),
      path.join(directory, destination),
    );
  }
  fs.chmodSync(proxy, 0o755);
  let executable = proxy;
  if (process.platform === "win32") {
    executable = path.join(directory, "native-proxy.cmd");
    const quote = (value: string) => `"${value.replaceAll("%", "%%")}"`;
    fs.writeFileSync(
      executable,
      `@echo off\r\n@setlocal DisableDelayedExpansion\r\n${quote(process.execPath)} ${quote(proxy)} %*\r\n`,
    );
  }
  return { proxy, executable };
}
