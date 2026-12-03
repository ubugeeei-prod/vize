import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  createReadStream,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type { Readable } from "node:stream";
export const MiB = 1024 * 1024;
export const limits = {
  zip: 400 * MiB,
  elf: 448 * MiB,
  text: 32 * MiB,
  protocol: 64 * MiB,
} as const;
export const totalLimit = 944 * MiB;
export type Category = keyof typeof limits;
export const hash = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");
export const decode = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
export function object(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
export function deadline(): number {
  const value = Number(process.env.PRODUCT_ARTIFACT_READER_DEADLINE_MS);
  assert(Number.isSafeInteger(value) && value > 0, "absolute work deadline required");
  return value;
}
export function remaining(): number {
  const value = deadline() - Date.now();
  assert(value > 5_000, "work deadline reached; partial inspection retained");
  return value;
}
export function workStream(source: Readable): Readable {
  const timer = setTimeout(
    () => source.destroy(new Error("absolute archive work deadline")),
    remaining() - 5_000,
  );
  source.once("close", () => clearTimeout(timer));
  source.once("end", () => clearTimeout(timer));
  return source;
}
export function safe(name: string): string {
  const path = name.endsWith("/") ? name.slice(0, -1) : name;
  assert(
    path &&
      !path.startsWith("/") &&
      !path.includes("\\") &&
      !path.includes("\0") &&
      path.split("/").every((x) => x && x !== "." && x !== ".."),
    "unsafe member path",
  );
  return path;
}
export function treeBytes(root: string): number {
  const entry = lstatSync(root);
  assert(!entry.isSymbolicLink(), "staging symlink refused");
  if (entry.isFile()) return entry.size;
  assert(entry.isDirectory());
  return readdirSync(root).reduce((n, leaf) => n + treeBytes(join(root, leaf)), 0);
}
export class Budget {
  readonly totals: Record<Category, number> = { zip: 0, elf: 0, text: 0, protocol: 0 };
  highWater = 0;
  constructor(baseline = 0) {
    this.charge("protocol", baseline);
  }
  charge(category: Category, size: number, status = false): void {
    assert(Number.isSafeInteger(size) && size >= 0);
    assert(
      this.totals[category] + size <=
        limits[category] - (category === "protocol" && !status ? MiB : 0),
      `${category} staging cap`,
    );
    const total = Object.values(this.totals).reduce((a, b) => a + b, 0) + size;
    assert(total <= totalLimit, "944MiB total staging cap");
    this.totals[category] += size;
    this.highWater = Math.max(this.highWater, total);
  }
  release(category: Category, size: number): void {
    assert(Number.isSafeInteger(size) && size >= 0 && size <= this.totals[category]);
    this.totals[category] -= size;
  }
}
export function writeFd(fd: number, bytes: Buffer): void {
  for (let at = 0; at < bytes.length;) {
    const written = writeSync(fd, bytes, at, bytes.length - at);
    assert(
      Number.isSafeInteger(written) && written > 0 && written <= bytes.length - at,
      "raw FD write made no valid progress",
    );
    at += written;
  }
}
export function store(
  path: string,
  bytes: Buffer,
  budget: Budget,
  category: Category = "protocol",
): void {
  budget.charge(category, bytes.length, true);
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFd(fd, bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function save(path: string, value: unknown, budget: Budget): void {
  store(path, Buffer.from(JSON.stringify(value, null, 2) + "\n"), budget);
}
export async function fileImage(path: string): Promise<{ bytes: number; sha256: string }> {
  const before = lstatSync(path, { bigint: true });
  assert(before.isFile() && !before.isSymbolicLink());
  const h = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path, { highWaterMark: 64 * 1024 })) {
    remaining();
    h.update(chunk);
    bytes += chunk.length;
  }
  remaining();
  const after = lstatSync(path, { bigint: true });
  assert.equal(before.ino, after.ino);
  assert.equal(before.mtimeNs, after.mtimeNs);
  assert.equal(before.size, after.size);
  assert.equal(BigInt(bytes), before.size);
  return { bytes, sha256: h.digest("hex") };
}
export function json(path: string): Record<string, unknown> {
  const bytes = readFileSync(path);
  assert(bytes.length <= 16 * MiB, "small JSON bound");
  const value: unknown = JSON.parse(decode(bytes));
  object(value);
  return value;
}
export function remove(path: string, budget: Budget, category: Category): void {
  const size = lstatSync(path).size;
  rmSync(path);
  budget.release(category, size);
}
export function under(root: string, path: string): void {
  const r = relative(root, path);
  assert(r && !r.startsWith(`..${sep}`) && r !== ".." && !r.startsWith(sep));
}
