import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const parsed: unknown = JSON.parse(fs.readFileSync(new URL("./pins.json", import.meta.url), "utf8"));
assert(record(parsed));
assert(typeof parsed.source === "string" && /^[0-9a-f]{40}$/u.test(parsed.source));
assert(typeof parsed.tree === "string" && /^[0-9a-f]{40}$/u.test(parsed.tree));
assert(typeof parsed.runtime === "string");
assert(record(parsed.sourceFiles));
const sourceFiles: Record<string, string> = {};
for (const [file, expected] of Object.entries(parsed.sourceFiles)) {
  assert(typeof expected === "string" && /^[0-9a-f]{64}$/u.test(expected));
  sourceFiles[file] = expected;
}
const pins = { source: parsed.source, tree: parsed.tree, runtime: parsed.runtime, sourceFiles };
const output = process.env.QA_OBSERVER_OUTPUT;
assert(output);
fs.mkdirSync(output, { recursive: true });
const write = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const git = (...args: string[]) =>
  execFileSync("git", ["--no-replace-objects", ...args], { encoding: "utf8" }).trim();
write("preflight.json", {
  platform: process.platform, arch: process.arch, node: process.version,
  source: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"),
  driver: process.env.QA_DRIVER_SHA, run: process.env.GITHUB_RUN_ID,
  autocrlf: git("config", "--get", "core.autocrlf"),
  autocrlfOrigins: git("config", "--show-origin", "--get-all", "core.autocrlf"), pins,
});
assert.equal(process.platform, "win32");
assert.match(process.version, /^v24\./u);
assert.equal(git("rev-parse", "HEAD"), pins.source);
assert.equal(git("rev-parse", "HEAD^{tree}"), pins.tree);
assert.equal(git("config", "--get", "core.autocrlf"), "false");
assert.equal(git("status", "--porcelain"), "");
for (const [file, expected] of Object.entries(pins.sourceFiles)) assert.equal(hash(file), expected, file);
const result = spawnSync(process.execPath, [
  "--test", "--test-reporter=tap", "tests/tooling/lsp-completion-native-observer.test.ts",
], {
  env: { ...process.env, VIZE_COMPLETION_OBSERVER_TEST_OUTPUT: path.join(output, "cases") },
  encoding: "utf8", timeout: 180_000, maxBuffer: 8 * 1024 * 1024,
});
fs.writeFileSync(path.join(output, "observer.tap"), result.stdout ?? "");
fs.writeFileSync(path.join(output, "observer.stderr"), result.stderr ?? "");
const outcome = {
  status: result.status, signal: result.signal, error: result.error?.message ?? null,
  tests: result.stdout?.match(/^# tests (\d+)$/mu)?.[1],
  pass: result.stdout?.match(/^# pass (\d+)$/mu)?.[1],
  fail: result.stdout?.match(/^# fail (\d+)$/mu)?.[1],
  skipped: result.stdout?.match(/^# skipped (\d+)$/mu)?.[1],
  sourceFilesUnchanged: Object.entries(pins.sourceFiles).every(([file, expected]) => hash(file) === expected),
  sourceCheckoutUnmodified: git("status", "--porcelain") === "", runtime: pins.runtime,
};
write("result.json", outcome);
console.log(JSON.stringify(outcome));
assert.equal(result.error, undefined);
assert.equal(result.signal, null);
assert.equal(result.status, 0);
assert.equal(outcome.tests, "4");
assert.equal(outcome.pass, "4");
assert.equal(outcome.fail, "0");
assert.equal(outcome.skipped, "0");
assert(outcome.sourceFilesUnchanged);
assert(outcome.sourceCheckoutUnmodified);
