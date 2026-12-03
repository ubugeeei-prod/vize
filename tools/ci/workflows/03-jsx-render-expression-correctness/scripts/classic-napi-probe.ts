/** Actual normal NAPI captures only. Mounted runtime runs in a separate payload. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { array, errorDetails, hash, read, record, sourceRef, sourceTree, write } from "./contract.ts";

const [root, evidence, expectedPath, deadlineText] = process.argv.slice(2);
assert(root && evidence && expectedPath && deadlineText && /^[0-9]+$/u.test(deadlineText));
const deadline = BigInt(deadlineText);
const directory = path.join(evidence, "classic-native");
fs.mkdirSync(directory, { recursive: true });
const expected = read(expectedPath);
record(expected);
assert(typeof expected.nodePath === "string" && typeof expected.sha256 === "string");
assert(typeof expected.token === "string");
for (const key of ["NAPI_RS_NATIVE_LIBRARY_PATH", "NAPI_RS_FORCE_WASI", "VIZE_ALLOW_NATIVE_VERSION_MISMATCH"])
  assert.equal(process.env[key], undefined, key);
const require = createRequire(path.join(root, "npm/native/package.json"));
const native: unknown = require(path.join(root, "npm/native/index.js"));
record(native);
assert(typeof native.getNativeBuildToken === "function" && typeof native.compileJsx === "function");
assert.equal(native.getNativeBuildToken(), expected.token);
const loaded = Object.keys(require.cache).filter((file) => file.endsWith(".node"));
assert.equal(loaded.length, 1);
assert.equal(fs.realpathSync(loaded[0]!), fs.realpathSync(expected.nodePath));
assert.equal(hash(fs.readFileSync(loaded[0]!)), expected.sha256);
write(path.join(directory, "identity.json"), {
  sourceRef, sourceTree, loaded: loaded[0], sha256: expected.sha256, token: expected.token,
  wrapper: require.resolve(path.join(root, "npm/native/index.js")),
});
const api = await import(pathToFileURL(path.join(root, "tests/tooling/support/jsx-classic-map-runtime-contract.ts")).href);
assert(typeof api.classicRuntimeCases === "function");
const inputs: unknown = api.classicRuntimeCases();
array(inputs);
assert.equal(inputs.length, 80);
/** Lossless JSON-data sidecar preserves undefined values instead of silently omitting them. */
function retainedValue(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === undefined) return { kind: "undefined" };
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return { kind: typeof value, value };
  if (typeof value === "number")
    return { kind: "number", value: Object.is(value, -0) ? "-0" : Number.isFinite(value) ? value : String(value) };
  if (typeof value === "bigint") return { kind: "bigint", value: String(value) };
  assert(typeof value === "object", "public result contains an opaque non-data value");
  assert(!ancestors.has(value), "public result contains a cycle");
  ancestors.add(value);
  try {
    const keys = Object.keys(value);
    return { kind: Array.isArray(value) ? "array" : "object",
      ...(Array.isArray(value) ? { length: value.length } : {}), keys, fields: keys.map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      assert(descriptor && Object.hasOwn(descriptor, "value"), "public result has an accessor");
      return { key, enumerable: descriptor.enumerable, configurable: descriptor.configurable,
        writable: descriptor.writable, value: retainedValue(descriptor.value, ancestors) };
    }) };
  } finally { ancestors.delete(value); }
}
const rows = inputs.map((input) => {
  record(input);
  return { ...input, actual: null as Record<string, unknown> | null, ownKeys: [] as string[],
    syntax: { status: null as number | null, signal: null as string | null, error: "UNATTEMPTED" as unknown },
    captureError: { state: "UNATTEMPTED" } as unknown };
});
const packet = {
  schema: "vize.jsx-classic-map-actual/v1", kind: "actual-normal-napi",
  candidate: { sourceRef, sourceTree, napiSha256: expected.sha256 },
  referenceSha256: "c560d1869def906a9395d55017b6cc262a48e6bc2104fd191b8ec0c84d8d8e90",
  routes: rows,
};
let started = 0, returned = 0;
const problems: unknown[] = [];
const save = () => {
  write(path.join(evidence, "classic-actual80.json"), packet);
  write(path.join(directory, "progress.json"), {
    planned: 80, started, returned, sharedWorkDeadlineNs: deadlineText,
    scope: "actual calls only; eighty planned rows never establish eighty completed calls",
  });
};
save();
for (const [index, input] of inputs.entries()) {
  const row = rows[index]!;
  const rawDirectory = path.join(directory, String(index));
  fs.mkdirSync(rawDirectory);
  try {
    record(input);
    assert(typeof input.source === "string");
    record(input.options);
    assert(process.hrtime.bigint() < deadline, "original shared work deadline expired");
    started++;
    save();
    const actual: unknown = native.compileJsx(input.source, input.options);
    returned++;
    write(path.join(rawDirectory, "public-lossless.json"), retainedValue(actual));
    record(actual);
    row.actual = actual;
    row.ownKeys = Object.keys(actual);
    row.captureError = null;
    save();
    assert(typeof actual.code === "string");
    const stdoutPath = path.join(rawDirectory, "syntax.stdout.bin");
    const stderrPath = path.join(rawDirectory, "syntax.stderr.bin");
    const stdout = fs.openSync(stdoutPath, "wx");
    let stderr: number | undefined;
    try {
      stderr = fs.openSync(stderrPath, "wx");
      const remainingMs = Number((deadline - process.hrtime.bigint()) / 1_000_000n);
      if (remainingMs <= 2_000) {
        row.syntax = { status: null, signal: null, error: "syntax launch refused before original deadline" };
      } else {
        const result = spawnSync(process.execPath, ["--input-type=module", "--check"], {
          input: Buffer.from(actual.code), stdio: ["pipe", stdout, stderr],
          timeout: Math.min(10_000, remainingMs - 2_000), killSignal: "SIGKILL",
        });
        row.syntax = { status: result.status, signal: result.signal,
          error: result.error === undefined ? null : errorDetails(result.error) };
      }
      // Persist actual status before decoding or interpreting either stream.
      write(path.join(rawDirectory, "syntax.status.json"), row.syntax);
    } finally {
      try { fs.fsyncSync(stdout); } finally { fs.closeSync(stdout); }
      if (stderr !== undefined) {
        try { fs.fsyncSync(stderr); } finally { fs.closeSync(stderr); }
      }
    }
    write(path.join(rawDirectory, "syntax.raw.json"), {
      ...row.syntax,
      stdout: { path: stdoutPath, bytes: fs.statSync(stdoutPath).size, sha256: hash(fs.readFileSync(stdoutPath)) },
      stderr: { path: stderrPath, bytes: fs.statSync(stderrPath).size, sha256: hash(fs.readFileSync(stderrPath)) },
    });
  } catch (error) {
    row.captureError = errorDetails(error);
    problems.push({ index, id: input, error: row.captureError });
  }
  save();
}
assert.equal(hash(fs.readFileSync(loaded[0]!)), expected.sha256);
assert.equal(native.getNativeBuildToken(), expected.token);
write(path.join(directory, "capture-errors.json"), problems);
write(path.join(directory, "terminal.json"), {
  started, returned, planned: 80, sourceRef, sourceTree, napiSha256: expected.sha256,
  interpretation: "compiler packets captured; no mounted runtime or backend-parity qualification here",
});
assert.equal(started, 80);
assert.equal(returned, 80);
assert.equal(problems.length, 0, "some actual public captures failed; all available rows retained");
