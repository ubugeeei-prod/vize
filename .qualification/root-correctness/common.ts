import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const BASE = "96a067b03dae28c6ffdd7aec7d90b604a9a16219";
export const HEAD = "4d0477d96d4f9c60b5da05b9208220e9f49fe2f0";
export const RECIPE = "cargo build --profile ci -p vize";
export const ROOT = process.cwd();
export const EVIDENCE = path.join(ROOT, "root-evidence");
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export function record(value: unknown, label = "object"): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), label);
}
export function json(value: unknown): asserts value is Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) json(entry);
    return;
  }
  record(value, "JSON value");
  for (const entry of Object.values(value)) json(entry);
}
export function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
export function sha(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function save(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
export function git(source: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: source, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.signal, null);
  return result.stdout.trim();
}
export function captured(
  command: string,
  args: string[],
  cwd: string,
  label: string,
  env = process.env,
): void {
  const directory = path.join(EVIDENCE, "commands", label);
  fs.mkdirSync(directory, { recursive: true });
  const stdout = fs.openSync(path.join(directory, "stdout.bin"), "w");
  const stderr = fs.openSync(path.join(directory, "stderr.bin"), "w");
  let result;
  try {
    result = spawnSync(command, args, {
      cwd,
      env,
      stdio: ["ignore", stdout, stderr],
      timeout: 90 * 60_000,
    });
  } finally {
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
  // Durable raw streams and the original outcome always precede assertions.
  save(path.join(directory, "outcome.json"), {
    command,
    args,
    cwd,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
  assert.equal(result.error, undefined, `${label}: ${result.error?.message}`);
  assert.equal(result.signal, null, label);
  assert.equal(result.status, 0, label);
}
export function sourceRoot(role: "base" | "head"): string {
  return path.join(ROOT, role);
}
export function clean(source: string, revision: string): void {
  assert.equal(git(source, "rev-parse", "HEAD"), revision);
  assert.equal(git(source, "status", "--porcelain", "--untracked-files=no"), "");
}
