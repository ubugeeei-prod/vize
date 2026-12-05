// Independently capture the original native producer only for the two closed
// legacy-client completion records whose successor adds resolve data.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sha256 } from "./sha256.ts";
import { sourceLspRuntimeEnvironment } from "../tooling/support/lsp/runtime-environment.ts";
import { stableTypeScriptRuntimePath } from "../tooling/support/typecheck-dependency.ts";
import type { BuildIdentity, LspFixture, NativeCompletionWitness } from "./lsp-types.ts";

export const COMPLETION_RESOLVE_IDS = [
  "lsp/regression/component-member-completion-12581",
  "lsp/regression/template-string-literal-completion",
] as const;

export type CompletionNativeProducer = {
  executable: string;
  sha256: string;
  version: string;
};

export function completionNativeProducer(root: string): CompletionNativeProducer {
  const executable = sourceLspRuntimeEnvironment(root).CORSA_PATH;
  assert(executable, "explicit original native producer required");
  const selected = stableTypeScriptRuntimePath(root);
  assert.equal(
    fs.realpathSync(executable),
    fs.realpathSync(selected),
    "closed successor uses the locked original SDK",
  );
  const metadata = JSON.parse(
    fs.readFileSync(path.join(path.dirname(selected), "../package.json"), "utf8"),
  );
  assert.equal(metadata.name, `@typescript/typescript-${process.platform}-${process.arch}`);
  assert.equal(metadata.version, "7.0.2");
  const version = spawnSync(executable, ["--version"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(version.status, 0);
  assert.equal(version.signal, null);
  assert.equal(version.error, undefined);
  assert.equal(version.stdout.trim(), "Version 7.0.2");
  return {
    executable,
    sha256: sha256(fs.readFileSync(executable)),
    version: version.stdout.trim(),
  };
}

export function prepareCompletionNativeWitness(
  fixture: LspFixture,
  root: string,
  build: BuildIdentity,
  producer: CompletionNativeProducer,
) {
  if (!COMPLETION_RESOLVE_IDS.some((id) => id === fixture.id)) return undefined;
  const binarySha256 = build.binarySha256;
  assert(binarySha256);
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "vize-completion-issued-")),
  );
  const proxy = path.join(directory, "native-proxy.cjs");
  fs.copyFileSync(
    fileURLToPath(new URL("./lsp-completion-native-proxy.cjs", import.meta.url)),
    proxy,
  );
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
  const syntax = spawnSync(process.execPath, ["--check", proxy], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
  let sourceCliPid: number | undefined;
  return {
    environment: {
      ...sourceLspRuntimeEnvironment(root),
      CORSA_PATH: executable,
      VIZE_COMPLETION_NATIVE_REAL: producer.executable,
      VIZE_COMPLETION_NATIVE_WIRE: directory,
    },
    bindSourceCli(pid: number | undefined) {
      assert(pid);
      sourceCliPid = pid;
    },
    capture(): NativeCompletionWitness {
      assert(sourceCliPid);
      const processes = fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => {
          const base = path.join(directory, entry.name);
          const launch = JSON.parse(fs.readFileSync(path.join(base, "process.json"), "utf8"));
          if (!launch.args.includes("--lsp")) return [];
          const client = fs.readFileSync(path.join(base, "stdin.bin"));
          const server = fs.readFileSync(path.join(base, "stdout.bin"));
          return [
            {
              launch,
              clientWireBase64: client.toString("base64"),
              serverWireBase64: server.toString("base64"),
              clientWireSha256: sha256(client),
              serverWireSha256: sha256(server),
            },
          ];
        });
      return {
        sourceRevision: build.sourceRevision,
        binarySha256,
        sourceCliPid,
        producer,
        processes,
      };
    },
    cleanup() {
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
