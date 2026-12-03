/** Source-only adaptation of 3fe guardian custody; full payload env travels only in RAM. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Budget, bootId } from "./shipping-budget.ts";
// Exact frozen invoke.ts key order, independently compared by source controls.
// Importing invoke.ts here would execute cwd-relative frozen contract readers
// before a controller/guardian can retain raw bytes in a foreign cwd.
export const GUARDIAN_SAFE_ENV_KEYS = [
  "NO_COLOR",
  "VIZE_BENCH",
  "LC_ALL",
  "LANG",
  "PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "XDG_CACHE_HOME",
  "GOMAXPROCS",
  "RAYON_NUM_THREADS",
] as const;
export function guardianBudget(anchor: Record<string, unknown>): Budget {
  // Only explicit host controls use Darwin's PID-local fake boot witness.
  // Production job anchors retain byte-exact boot/tuple validation.
  return new Budget(anchor.mode === "host-control" ? { ...anchor, bootId: bootId() } : anchor);
}
export const CLOCK = {
  id: "node-hrtime-before-payload-spawn-to-direct-close-v1",
  source: "process.hrtime.bigint",
  start: "immediately before payload spawn",
  end: "entry to first direct-child close callback before probe/persistence",
  guardianStartupExcluded: true,
  finalizationExcluded: true,
  pidCustodyInsideInterval: true,
} as const;
export type Registry = { root: string; token: string };
export type Registration = { registry: Registry; directory: string; id: string };
export type Request = {
  version: 1;
  id: string;
  controllerPid: number;
  binary: string;
  args: string[];
  cwd: string;
  directory: string;
  mode: "original-gnu" | "direct-native";
  capMs: number;
  graceMs: number;
  receiptEnv: NodeJS.ProcessEnv;
  anchor: Record<string, unknown>;
  registration: Registration | null;
  master: boolean;
};
export function object(v: unknown): asserts v is Record<string, unknown> {
  assert.ok(v !== null && typeof v === "object" && !Array.isArray(v));
}
export function strings(v: unknown): asserts v is string[] {
  assert.ok(Array.isArray(v) && v.every((x) => typeof x === "string"));
}
export function environment(v: unknown): asserts v is NodeJS.ProcessEnv {
  object(v);
  assert.ok(Object.values(v).every((x) => typeof x === "string"));
}
export function read(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
export function durable(file: string, value: unknown, exclusive = true): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, exclusive ? "wx" : "w", 0o600);
  try {
    const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
    let at = 0;
    while (at < bytes.length) {
      const n = fs.writeSync(fd, bytes.subarray(at));
      assert.ok(n > 0 && n <= bytes.length - at);
      at += n;
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
export function safeEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  // Supported physical cache root is non-secret invocation custody, like XDG/TMP.
  for (const key of [...GUARDIAN_SAFE_ENV_KEYS, "VIZE_CANON_CACHE_ROOT"])
    if (typeof env[key] === "string") result[key] = env[key];
  return result;
}
export function registration(v: unknown): asserts v is Registration {
  object(v);
  object(v.registry);
  assert.equal(typeof v.registry.root, "string");
  assert.equal(typeof v.registry.token, "string");
  assert.equal(typeof v.directory, "string");
  assert.equal(typeof v.id, "string");
}
export function request(v: unknown): asserts v is Request {
  object(v);
  assert.equal(v.version, 1);
  assert.ok(Number.isSafeInteger(v.controllerPid) && Number(v.controllerPid) > 1);
  for (const k of ["id", "binary", "cwd", "directory"]) assert.equal(typeof v[k], "string");
  strings(v.args);
  environment(v.receiptEnv);
  object(v.anchor);
  assert.deepEqual(safeEnvironment(v.receiptEnv), v.receiptEnv);
  assert.ok(v.mode === "direct-native" || v.mode === "original-gnu");
  assert.ok(Number.isSafeInteger(v.capMs) && Number(v.capMs) > 0);
  assert.ok(
    Number.isSafeInteger(v.graceMs) && Number(v.graceMs) >= 0 && Number(v.graceMs) <= 60_000,
  );
  assert.equal(typeof v.master, "boolean");
  if (v.registration !== null) registration(v.registration);
  assert.ok(!v.master || v.registration !== null);
}
