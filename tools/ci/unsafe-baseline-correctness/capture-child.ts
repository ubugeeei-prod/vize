// Passive synchronous child-process custody for correctness attribution only.
// No command, argument, return value, error object, fixture or product is changed.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { threadId } from "node:worker_threads";

const directory = process.env.UNSAFE_BASELINE_CHILD_CAPTURE;
assert.ok(directory, "explicit diagnostic capture directory");
fs.mkdirSync(directory, { recursive: true });
const processDirectory = fs.mkdtempSync(path.join(directory, `${process.pid}-${threadId}-`));
let sequence = 0;
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
function bytes(value: unknown): Buffer {
  if (typeof value === "string") return Buffer.from(value);
  return Buffer.isBuffer(value) ? value : Buffer.alloc(0);
}
for (const name of ["spawnSync", "execFileSync", "execSync"]) {
  const original: unknown = Reflect.get(childProcess, name);
  assert.equal(typeof original, "function");
  Reflect.set(childProcess, name, function (this: unknown, ...args: unknown[]) {
    const id = `${process.pid}-${sequence++}`;
    const prefix = path.join(processDirectory, id);
    let result: unknown;
    let thrown: unknown;
    let didThrow = false;
    try {
      result = Reflect.apply(original as (...args: unknown[]) => unknown, this, args);
      return result;
    } catch (error) {
      didThrow = true;
      thrown = error;
      throw error;
    } finally {
      const value = record(didThrow ? thrown : result);
      const options = record(args[Array.isArray(args[1]) ? 2 : 1]);
      const stdout = name === "spawnSync" || didThrow ? bytes(value.stdout) : bytes(result);
      const stderr = bytes(value.stderr);
      const failure = didThrow ? thrown : value.error;
      try {
        fs.writeFileSync(`${prefix}.stdout`, stdout);
        fs.writeFileSync(`${prefix}.stderr`, stderr);
        if (options.input !== undefined) fs.writeFileSync(`${prefix}.stdin`, bytes(options.input));
        fs.writeFileSync(
          `${prefix}.json`,
          JSON.stringify(
            {
              observer: "synchronous original result; correctness-only, no timing credit",
              node_pid: process.pid,
              parent_pid: process.ppid,
              method: name,
              command: args[0],
              args: Array.isArray(args[1]) ? args[1] : [],
              cwd: options.cwd ?? process.cwd(),
              did_throw: didThrow,
              status: name === "spawnSync" || didThrow ? (value.status ?? null) : 0,
              signal: value.signal ?? null,
              error:
                failure instanceof Error
                  ? {
                      name: failure.name,
                      message: failure.message,
                      code: record(failure).code ?? null,
                    }
                  : null,
              native_pid: value.pid ?? null,
              stdout_bytes: stdout.length,
              stderr_bytes: stderr.length,
              stderr_scope:
                name === "spawnSync" || didThrow
                  ? "original returned payload"
                  : "unavailable in successful exec return; outer logs retained",
            },
            null,
            2,
          ) + "\n",
        );
      } catch (error) {
        throw new Error("UNSAFE_BASELINE_CAPTURE_FAILURE", { cause: error });
      }
    }
  });
}
syncBuiltinESMExports();
