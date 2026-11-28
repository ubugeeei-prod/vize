import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanEnv, Recorder, success } from "../../../../support/config/windows_consumer/common.ts";

export const repository = fileURLToPath(new URL("../../../../../", import.meta.url));
export const output = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "vize-native-runtime");
export const consumer = path.join(output, "consumer");
mkdirSync(output, { recursive: true });
export const recorder = new Recorder(path.join(output, "commands"));

/** Actual installed consumers do not inherit native or Node resolution overrides. */
export function environment(): NodeJS.ProcessEnv {
  const result = cleanEnv();
  for (const key of Object.keys(result))
    if (key.startsWith("VIZE_") || key.startsWith("NAPI_RS_")) delete result[key];
  delete result.NODE_OPTIONS;
  delete result.NODE_PATH;
  return { ...result, NO_COLOR: "1" };
}

export function command(
  label: string,
  argv: readonly string[],
  cwd = repository,
  env = environment(),
  timeout = 10 * 60_000,
) {
  const packet = recorder.run(label, argv, cwd, env, timeout);
  success(packet);
  return packet;
}

export function json<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

export function save(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

export function source(): string {
  assert.equal(
    command("tracked-source", [
      "git",
      "status",
      "--porcelain",
      "--untracked-files=no",
    ]).stdout.trim(),
    "",
  );
  const value = command("source", ["git", "rev-parse", "HEAD"]).stdout.trim();
  assert.match(value, /^[a-f0-9]{40}$/);
  return value;
}

export interface Product {
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly unpackedSize: number;
  readonly manifests: {
    readonly beforePreparation: { bytes: number; sha256: string };
    readonly prepared: { bytes: number; sha256: string };
  };
}

export interface Products {
  readonly source: string;
  readonly sourceArchive: { readonly bytes: number; readonly sha256: string };
  readonly products: readonly Product[];
  readonly native: {
    readonly source: string;
    readonly releaseVersion: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly nodeFile: string;
    readonly nativeBuildToken: string;
  };
  readonly sdkCompiler: {
    readonly source: string;
    readonly releaseVersion: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly nodeFile: string;
    readonly nativeBuildToken: string;
  };
}
