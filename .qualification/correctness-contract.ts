import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const sha = (value: string | Uint8Array): string =>
  createHash("sha256").update(value).digest("hex");
export function object(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
function text(value: unknown): asserts value is string {
  assert(typeof value === "string" && value.length > 0);
}
export interface FileImage {
  path: string;
  sha256: string;
}
export interface RequiredTest {
  name: string;
  source: string;
  sourceSha256: string;
}
export interface CorrectnessManifest {
  schema: 1;
  id: string;
  source: string;
  tree: string;
  parent: string;
  rust: string;
  profile: "ci";
  cargoBuildJobs: 2;
  runner: "ubuntu-24.04";
  testCount: 19;
  tests: RequiredTest[];
  oracles: FileImage[];
  locks: FileImage[];
  runtime: {
    corsaVersion: string;
    corsaSha256: string;
    vueVersion: string;
    vuePackageJsonSha256: string;
  };
  scope: string;
}
export function parseManifest(value: unknown): CorrectnessManifest {
  object(value);
  assert.equal(value.schema, 1);
  assert.equal(value.cargoBuildJobs, 2);
  assert.equal(value.runner, "ubuntu-24.04");
  assert.equal(value.testCount, 19);
  assert.equal(value.profile, "ci");
  for (const field of ["id", "source", "tree", "parent", "rust", "scope"]) text(value[field]);
  for (const field of ["source", "tree", "parent"])
    assert(/^[a-f0-9]{40}$/u.test(String(value[field])));
  assert(Array.isArray(value.tests) && value.tests.length === 19);
  const names = new Set<string>();
  for (const row of value.tests) {
    object(row);
    text(row.name);
    text(row.source);
    text(row.sourceSha256);
    assert(!names.has(row.name));
    names.add(row.name);
    assert(/^[a-f0-9]{64}$/u.test(row.sourceSha256));
  }
  for (const field of ["oracles", "locks"]) {
    assert(Array.isArray(value[field]));
    for (const row of value[field]) {
      object(row);
      text(row.path);
      text(row.sha256);
      assert(/^[a-f0-9]{64}$/u.test(row.sha256));
    }
  }
  assert(Array.isArray(value.locks) && value.locks.length === 4);
  object(value.runtime);
  for (const field of ["corsaVersion", "corsaSha256", "vueVersion", "vuePackageJsonSha256"])
    text(value.runtime[field]);
  for (const field of ["corsaSha256", "vuePackageJsonSha256"])
    assert(/^[a-f0-9]{64}$/u.test(String(value.runtime[field])));
  return value as unknown as CorrectnessManifest;
}

export function assertOneActualTest(stdout: string, name: string): void {
  const lines = stdout.split(/\r?\n/u);
  assert.equal(
    lines.filter((line) => line === `test ${name} ... ok`).length,
    1,
    "the exact required Rust test must execute positively",
  );
  const summaries = lines.filter((line) => line.startsWith("test result:"));
  assert.equal(summaries.length, 1);
  assert.match(
    summaries[0]!,
    /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out; finished in /u,
  );
}

export function assertActualTestElf(
  value: unknown,
): asserts value is Record<string, unknown> & { executable: string } {
  object(value);
  assert.equal(value.reason, "compiler-artifact");
  object(value.target);
  object(value.profile);
  assert.equal(value.target.name, "vize_canon");
  assert.equal(value.profile.test, true);
  assert.equal(value.profile.debug_assertions, true);
  assert.equal(value.profile.debuginfo, 0);
  assert(Array.isArray(value.features));
  assert.deepEqual([...value.features].sort(), ["default", "native"]);
  text(value.executable);
}

export function cargoRows(stdout: string): unknown[] {
  return stdout
    .split(/\r?\n/u)
    .filter((line) => line.trim().length > 0)
    .map((line): unknown => {
      const value: unknown = JSON.parse(line);
      object(value);
      return value;
    });
}
