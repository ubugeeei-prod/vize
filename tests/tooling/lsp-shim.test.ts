// The `vize` package ships `bin/vize-lsp`, the command editors start. Through
// npm's `.bin` link it runs the native `vize-lsp` from the installed platform
// package, and hands any layout it cannot prove to the Node launcher.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cli = path.join(root, "npm/cli");
const shim = path.join(cli, "bin/vize-lsp");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "vize-lsp-shim-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));
const posix = process.platform !== "win32";

function hostPlatform(): string | undefined {
  const arch = { arm64: "arm64", x64: "x64" }[process.arch as string];
  if (arch === undefined) return undefined;
  if (process.platform === "darwin") return `darwin-${arch}`;
  if (process.platform !== "linux") return undefined;
  let libc = "gnu";
  try {
    if (fs.readFileSync("/usr/bin/ldd", "utf8").includes("musl")) libc = "musl";
  } catch {
    // No ldd: the shim also reports gnu unless a musl loader exists.
  }
  return `linux-${arch}-${libc}`;
}

/** A project with the `vize` package linked into `.bin` as npm does. */
function project(nativeServer: boolean): { dir: string; bin: string } {
  const dir = fs.mkdtempSync(path.join(scratch, "project-"));
  const modules = path.join(dir, "node_modules");
  const write = (packageDir: string, name: string) => {
    fs.mkdirSync(packageDir, { recursive: true });
    fs.writeFileSync(
      path.join(packageDir, "package.json"),
      `{\n  "name": "${name}",\n  "version": "9.9.9"\n}\n`,
    );
  };
  const cliDir = path.join(modules, "vize");
  write(cliDir, "vize");
  fs.mkdirSync(path.join(cliDir, "bin"));
  fs.copyFileSync(shim, path.join(cliDir, "bin/vize-lsp"));
  fs.chmodSync(path.join(cliDir, "bin/vize-lsp"), 0o755);
  // The Node launcher stand-in reports how it was started.
  fs.writeFileSync(
    path.join(cliDir, "bin/vize"),
    "process.stdout.write(`node launcher: ${process.argv.slice(2).join(' ')}`);\n",
  );
  write(path.join(modules, "@vizejs/native"), "@vizejs/native");
  const platformDir = path.join(modules, `@vizejs/native-${hostPlatform()}`);
  write(platformDir, `@vizejs/native-${hostPlatform()}`);
  if (nativeServer) {
    fs.writeFileSync(
      path.join(platformDir, "vize-lsp"),
      `#!/bin/sh\nprintf 'native server: %s' "$*"\n`,
      { mode: 0o755 },
    );
  }
  fs.mkdirSync(path.join(modules, ".bin"));
  const bin = path.join(modules, ".bin/vize-lsp");
  fs.symlinkSync("../vize/bin/vize-lsp", bin);
  return { dir, bin };
}

function start(bin: string, cwd: string) {
  return spawnSync(bin, ["--debug"], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, NODE: process.execPath },
  });
}

const skip = posix && hostPlatform() !== undefined ? false : "no native platform package";

test("the npm link starts the native language server with its arguments", { skip }, () => {
  const { dir, bin } = project(true);
  const result = start(bin, dir);
  assert.deepEqual(
    [result.status, result.stdout, result.stderr],
    [0, "native server: --debug", ""],
  );
});

test("without a native language server the Node launcher serves `vize lsp`", { skip }, () => {
  const { dir, bin } = project(false);
  const result = start(bin, dir);
  assert.deepEqual(
    [result.status, result.stdout, result.stderr],
    [0, "node launcher: lsp --debug", ""],
  );
});

test("the vize package exposes the shim as an executable `vize-lsp` bin", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(cli, "package.json"), "utf8")) as {
    bin: Record<string, string>;
  };
  assert.equal(manifest.bin["vize-lsp"], "bin/vize-lsp");
  if (posix) assert.equal(fs.statSync(shim).mode & 0o111, 0o111);
});
