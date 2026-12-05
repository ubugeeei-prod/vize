// Use the reporter's exact launcher without changing the workflow's own Node.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function reportedNode(directory: string): Promise<{
  executable: string;
  version: string;
  sha256: string;
}> {
  const version = "v24.16.0";
  const artifact = `win-${process.arch}/node.exe`;
  const base = `https://nodejs.org/dist/${version}/`;
  const [manifest, download] = await Promise.all([
    fetch(`${base}SHASUMS256.txt`),
    fetch(`${base}${artifact}`),
  ]);
  assert.equal(manifest.status, 200);
  assert.equal(download.status, 200);
  const row = (await manifest.text())
    .split("\n")
    .map((line) => line.trim().split(/\s+/u))
    .find(([, name]) => name === artifact);
  assert.ok(row, `${artifact} is missing from ${version}'s checksum manifest`);
  const bytes = Buffer.from(await download.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  assert.equal(sha256, row[0]);
  mkdirSync(directory, { recursive: true });
  const executable = join(directory, "node.exe");
  writeFileSync(executable, bytes);
  return { executable, version, sha256 };
}
