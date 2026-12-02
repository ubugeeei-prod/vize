import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const base = "712dea29a3fae961a309eb45db7a58c673815d32";
export const head = "6a2a146153c61dcc8aeb12f8a1938272598d0800";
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
