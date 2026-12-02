import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function object(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) throw new Error(`${label}: expected object`);
  return value;
}
export function keys(
  value: unknown,
  names: readonly string[],
  label: string,
): Record<string, unknown> {
  const row = object(value, label);
  if (Object.keys(row).sort().join("\0") !== [...names].sort().join("\0"))
    throw new Error(`${label}: incorrect fields`);
  return row;
}
export function string(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`${label}: expected string`);
  return value;
}
export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: expected array`);
  return value;
}
export function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error(`${label}: expected nonnegative integer`);
  return value;
}
export function boolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label}: expected boolean`);
  return value;
}
export function json(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(json);
  const row = object(value, "JSON");
  return Object.fromEntries(Object.entries(row).map(([key, child]) => [key, json(child)]));
}
export function decode(bytes: Buffer): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function parse(bytes: Buffer): unknown {
  return JSON.parse(decode(bytes));
}
export function readJson(path: string): unknown {
  return parse(readFileSync(path));
}
export function sha(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function writeJson(path: string, value: Json): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}
type Callable = (...args: unknown[]) => unknown;
function isCallable(value: unknown): value is Callable {
  return typeof value === "function";
}
export function callable(owner: unknown, name: string): { owner: object; method: Callable } {
  if ((typeof owner !== "object" || owner === null) && typeof owner !== "function")
    throw new Error(`Missing provider ${name}`);
  const method: unknown = Reflect.get(owner, name);
  if (!isCallable(method)) throw new Error(`Missing provider method ${name}`);
  return { owner, method };
}
export function call(owner: unknown, name: string, args: readonly unknown[]): unknown {
  const selected = callable(owner, name);
  return Reflect.apply(selected.method, selected.owner, args);
}
export function run(
  command: string,
  args: readonly string[],
  cwd: string,
  custody: string,
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  mkdirSync(custody, { recursive: true });
  const result = spawnSync(command, args, {
    cwd,
    env: { ...env, PATH: dirname(process.execPath) + delimiter + (env.PATH ?? "") },
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.alloc(0);
  const stderr = Buffer.isBuffer(result.stderr) ? result.stderr : Buffer.alloc(0);
  // Raw bytes and termination state are retained before decoding or assertions.
  writeFileSync(join(custody, `${name}.stdout.bin`), stdout);
  writeFileSync(join(custody, `${name}.stderr.bin`), stderr);
  writeJson(join(custody, `${name}.status.json`), {
    command,
    args: [...args],
    status: result.status,
    signal: result.signal,
    spawnError: result.error?.message ?? null,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
  });
  if (result.error || result.status !== 0 || result.signal !== null)
    throw new Error(`${name}: process failed; inspect retained raw bytes/status`);
  return stdout;
}
