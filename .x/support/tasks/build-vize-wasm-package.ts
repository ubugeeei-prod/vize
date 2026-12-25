/**
 * Builds the WebAssembly package used for npm publication.
 *
 * Usage: node .x/support/tasks/build-vize-wasm-package.ts [--check]
 *
 * `--check` type-checks exactly the release crate configuration and stops, so
 * PR and queue checks catch a broken WASM build before a release does.
 *
 * The release workflow treats `ffi/wasm` as a generated artifact. This command
 * builds the Rust crate for `wasm32-unknown-unknown`, runs `wasm-bindgen`, and
 * then restores the checked-in `package.json` from `HEAD` so build tools do not
 * overwrite package metadata that must stay version-controlled.
 */
import fs from "node:fs";

import {
  type CommandEnvironment,
  collectStdout,
  isEntrypoint,
  printLine,
  runCommand,
  runEntrypoint,
} from "../command-runtime.ts";
import { publishedWasmName, wasmRustflags } from "./build-vitrine-wasm.ts";

/** Returns the complete Cargo environment for the browser WASM release build. */
export function wasmPackageCargoEnvironment(
  env: CommandEnvironment = process.env,
): CommandEnvironment {
  return { ...env, RUSTFLAGS: wasmRustflags(env), CARGO_PROFILE_RELEASE_PANIC: "abort" };
}

/** The single release crate configuration, built or only checked. */
export function wasmPackageCargoArgs(command: "build" | "check"): string[] {
  return [
    command,
    "--release",
    "-p",
    "vize_ffi",
    "--no-default-features",
    "--features",
    "wasm",
    "--target",
    "wasm32-unknown-unknown",
  ];
}

export function main(args: readonly string[] = process.argv.slice(2)): number {
  const check = args.length === 1 && args[0] === "--check";
  if (args.length > 0 && !check) {
    printLine("Usage: node .x/support/tasks/build-vize-wasm-package.ts [--check]");
    return 1;
  }
  const cargoExit = runCommand("cargo", wasmPackageCargoArgs(check ? "check" : "build"), {
    env: wasmPackageCargoEnvironment(),
  });
  if (check) return cargoExit;
  if (cargoExit !== 0) {
    printLine("Failed to build the WASM crate");
    return 1;
  }

  const bindgenExit = runCommand("wasm-bindgen", [
    "target/wasm32-unknown-unknown/release/vize_ffi.wasm",
    "--out-dir",
    "ffi/wasm",
    "--out-name",
    publishedWasmName,
    "--target",
    "web",
  ]);
  if (bindgenExit !== 0) {
    printLine("Failed to run wasm-bindgen");
    return 1;
  }

  const restore = collectStdout("git", ["show", "HEAD:ffi/wasm/package.json"]);
  if (restore.exitCode !== 0) {
    printLine("Failed to restore ffi/wasm/package.json from HEAD");
    return 1;
  }
  fs.writeFileSync("ffi/wasm/package.json", restore.stdout);
  return 0;
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => main());
