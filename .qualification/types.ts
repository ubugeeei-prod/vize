import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const base = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
export const head = "96a067b03dae28c6ffdd7aec7d90b604a9a16219";
export const sides = ["base", "head"] as const;
export type Side = (typeof sides)[number];
export const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
export const readJson = <T>(filename: string): T => JSON.parse(readFileSync(filename, "utf8")) as T;

export type SourceRecord = {
  head: string;
  tree: string;
  functions: Record<
    string,
    {
      file: string;
      sha256: string;
      source: string;
      observerSha256: string;
      scope?: string;
    }
  >;
  sourceFiles: Record<string, string>;
  allocatorPreambleSha256: string;
  probeSha256: string;
  profile: string;
  scope: string;
};

export type BinaryRecord = {
  probe: { path: string; sha256: string };
  cli: { path: string; sourcePath: string; sha256: string; bytes: number };
  libraries: Record<string, { path: string; sha256: string }>;
  probeCompileCommand: string[];
};

export function median(values: number[]): number {
  assert.ok(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
