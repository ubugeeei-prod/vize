import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type Files = Record<string, string>;
export type Row = Record<string, unknown>;
export function object(value: unknown): Row {
  assert.ok(isRecord(value));
  return value;
}
export function array(value: unknown): unknown[] {
  assert.ok(Array.isArray(value));
  const entries: unknown[] = [];
  for (const entry of value) entries.push(entry);
  return entries;
}
export function string(value: unknown): string {
  assert.ok(typeof value === "string");
  return value;
}
export function number(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isFinite(value));
  return value;
}
export function callable(value: unknown): (...args: unknown[]) => unknown {
  assert.ok(isCallable(value));
  return value;
}
function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === "function";
}
export function read(file: string): unknown {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  return parsed;
}
export function write(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
export const hash = (file: string): string =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
export function tree(directory: string): Files {
  return Object.fromEntries(
    fs
      .readdirSync(directory, { recursive: true, encoding: "utf8" })
      .sort()
      .filter((name) => fs.statSync(path.join(directory, name)).isFile())
      .map((name) => [name, hash(path.join(directory, name))]),
  );
}
export function files(value: unknown): Files {
  return Object.fromEntries(
    Object.entries(object(value)).map(([name, digest]) => [name, string(digest)]),
  );
}
export interface Source {
  root: string;
  ref: string;
  tree: string;
}
export interface Variant {
  directory: string;
  files: Files;
}
export interface Prepared {
  source: Record<string, Source>;
  variants: Record<string, Variant>;
  consumer: string;
  native: { token: string; binaryHash: string; binding: string };
  harness: Files;
  fixture: Files;
  consumerLock: string;
  hmrOracleOwners: Files;
  execution: Files;
  nativeInstalled: { directory: string; files: Files };
  oracle: { directory: string; files: Files };
  tarballs: Record<string, { file: string; sha256: string }>;
}
export function prepared(value: unknown): Prepared {
  const p = object(value),
    native = object(p.native),
    installed = object(p.nativeInstalled),
    oracle = object(p.oracle);
  return {
    source: Object.fromEntries(
      Object.entries(object(p.source)).map(([role, item]) => {
        const s = object(item);
        return [role, { root: string(s.root), ref: string(s.ref), tree: string(s.tree) }];
      }),
    ),
    variants: Object.fromEntries(
      Object.entries(object(p.variants)).map(([role, item]) => {
        const v = object(item);
        return [role, { directory: string(v.directory), files: files(v.files) }];
      }),
    ),
    consumer: string(p.consumer),
    native: {
      token: string(native.token),
      binaryHash: string(native.binaryHash),
      binding: string(native.binding),
    },
    harness: files(p.harness),
    fixture: files(p.fixture),
    consumerLock: string(p.consumerLock),
    hmrOracleOwners: files(p.hmrOracleOwners),
    execution: files(p.execution),
    nativeInstalled: { directory: string(installed.directory), files: files(installed.files) },
    oracle: { directory: string(oracle.directory), files: files(oracle.files) },
    tarballs: Object.fromEntries(
      Object.entries(object(p.tarballs)).map(([name, item]) => {
        const t = object(item);
        return [name, { file: string(t.file), sha256: string(t.sha256) }];
      }),
    ),
  };
}
export function verifyInstalled(p: Prepared, verifyOracle = false): void {
  assert.equal(hash(path.join(p.consumer, "package-lock.json")), p.consumerLock);
  for (const [file, digest] of Object.entries(p.execution))
    assert.equal(hash(path.join(p.consumer, file)), digest, file);
  assert.deepEqual(
    tree(p.nativeInstalled.directory),
    p.nativeInstalled.files,
    "installed Native loader/glue/binding changed",
  );
  if (verifyOracle)
    assert.deepEqual(tree(p.oracle.directory), p.oracle.files, "TypeScript AST oracle changed");
}
export function verifyHarness(p: Prepared, root: string): void {
  assert.deepEqual(tree(root), p.harness);
  assert.equal(
    fs.realpathSync(path.join(root, "node_modules")),
    fs.realpathSync(path.join(p.consumer, "node_modules")),
    "frozen harness dependency target changed",
  );
}
export interface Native {
  getNativeBuildToken(): string;
  classifyVitePluginRequest(id: string): unknown;
  resolveViteVuePath(root: string, id: string, importer?: string | null): string;
}
function isNative(value: unknown): value is Native {
  return (
    isRecord(value) &&
    typeof value.getNativeBuildToken === "function" &&
    typeof value.classifyVitePluginRequest === "function" &&
    typeof value.resolveViteVuePath === "function"
  );
}
export function native(value: unknown): Native {
  assert.ok(isNative(value));
  return value;
}
export function pathArguments(value: unknown): [string, string, string | null | undefined] {
  const args = array(value);
  assert.ok(args.length === 2 || args.length === 3);
  assert.ok(args[2] === undefined || args[2] === null || typeof args[2] === "string");
  return [string(args[0]), string(args[1]), args[2]];
}
export function canonicalPaths(value: unknown): unknown[][] {
  return array(value)
    .map((entry) => {
      const row = array(entry);
      assert.equal(row.length, 2);
      string(row[0]);
      return row;
    })
    .sort((a, b) => (string(a[0]) < string(b[0]) ? -1 : string(a[0]) > string(b[0]) ? 1 : 0));
}
export function verifyPathCustody(stem: string, counts: Row): unknown[][] {
  const paths = canonicalPaths(read(stem + ".paths.json"));
  assert.equal(hash(stem + ".paths.json"), counts.rawPathSha256);
  assert.equal(hash(stem + ".paths.canonical.json"), counts.pathSha256);
  assert.equal(
    fs.readFileSync(stem + ".paths.canonical.json", "utf8"),
    JSON.stringify(paths) + "\n",
    "raw path vector must reconstruct canonical bytes",
  );
  assert.equal(paths.length, counts.pathRows);
  return paths;
}
