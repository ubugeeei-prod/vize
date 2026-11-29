import assert from "node:assert/strict";
import type { SourceBaseline } from "./source-baseline.ts";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanEnv, Recorder, success } from "../../../../support/config/windows_consumer/common.ts";
import { fileImage, inside } from "../../../../support/release/computed_event_custody.ts";

export const repository = fileURLToPath(new URL("../../../../../", import.meta.url));
export const output = path.join(
  process.env.RUNNER_TEMP ?? os.tmpdir(),
  "vize-native-target-discovery",
);
mkdirSync(output, { recursive: true });
export const recorder = new Recorder(path.join(output, "commands"));

/** Consumer runs use the normal installed package graph, without binding or version overrides. */
export function consumerEnvironment(): NodeJS.ProcessEnv {
  const environment = cleanEnv();
  for (const key of Object.keys(environment))
    if (key.startsWith("VIZE_") || key.startsWith("NAPI_RS_")) delete environment[key];
  delete environment.NODE_OPTIONS;
  delete environment.NODE_PATH;
  delete environment.FORCE_COLOR;
  return { ...environment, NO_COLOR: "1" };
}

export function command(
  label: string,
  argv: readonly string[],
  cwd = repository,
  environment = consumerEnvironment(),
  timeout = 240_000,
) {
  const packet = recorder.run(label, argv, cwd, environment, timeout);
  success(packet);
  return packet;
}

export function currentSource(): string {
  const source = command("source", ["git", "rev-parse", "HEAD"]).stdout.trim();
  assert.match(source, /^[a-f\d]{40}$/u);
  return source;
}

export function assertCleanSource(source: string): void {
  assert.equal(command("final-source", ["git", "rev-parse", "HEAD"]).stdout.trim(), source);
  assert.equal(
    command("tracked-source", [
      "git",
      "status",
      "--porcelain",
      "--untracked-files=no",
    ]).stdout.trim(),
    "",
  );
}

export function readJson<T>(filename: string): T {
  return JSON.parse(readFileSync(filename, "utf8")) as T;
}

export function writeJson(filename: string, value: unknown): void {
  mkdirSync(path.dirname(filename), { recursive: true });
  writeFileSync(filename, `${JSON.stringify(value, null, 2)}\n`);
}

export interface PackedProduct {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly unpackedSize: number;
}

export interface PackedProducts {
  readonly format: "vize.native-target.packed-products";
  readonly formatVersion: 1;
  readonly source: string;
  readonly base: string;
  readonly baselineAuthority: SourceBaseline;
  readonly products: readonly PackedProduct[];
  readonly observers: readonly {
    readonly file: string;
    readonly bytes: number;
    readonly sha256: string;
  }[];
  readonly nativeReceipt: {
    readonly source: string;
    readonly nativeBuildToken: string;
    readonly sha256: string;
    readonly nodeFile: string;
    readonly bytes: number;
  };
}

/** Resolves only artifact-owned, byte-verified tarballs after cross-job transport. */
export function packedFile(
  root: string,
  product: Pick<PackedProduct, "file" | "bytes" | "sha256">,
): string {
  const filename = path.resolve(root, product.file);
  assert(inside(root, filename), "tarball must remain inside the downloaded artifact");
  const image = fileImage(filename);
  assert.equal(image.bytes, product.bytes);
  assert.equal(image.sha256, product.sha256);
  return filename;
}
