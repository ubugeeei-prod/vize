import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";

export interface FileEvidence {
  path: string;
  bytes: number;
  sha256: string;
}
interface ReceiptEvidence extends FileEvidence {
  key: string;
}
export interface CacheWitness {
  receipts: ReceiptEvidence[];
  buildInfo: FileEvidence[];
}

export function cacheWitness(root: string): CacheWitness {
  const receipts: ReceiptEvidence[] = [],
    buildInfo: FileEvidence[] = [];
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name),
        info = lstatSync(path);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) walk(path);
      else if (info.isFile() && name.endsWith(".tsbuildinfo")) {
        const data = readFileSync(path);
        const record = {
          path: relative(root, path).split(sep).join("/"),
          bytes: data.length,
          sha256: sha(data),
        };
        if (name.endsWith(".receipt.tsbuildinfo")) {
          const receipt: unknown = JSON.parse(data.toString("utf8"));
          object(receipt, "cache receipt must be an object");
          assert(typeof receipt.key === "string" && receipt.key.length > 0, "empty receipt key");
          receipts.push({ ...record, key: receipt.key });
        } else buildInfo.push(record);
      }
    }
  };
  if (existsSync(root)) walk(root);
  return { receipts, buildInfo };
}

export function stableReceipts(before: CacheWitness, after: CacheWitness): void {
  assert(before.receipts.length > 0 && after.receipts.length > 0, "warm receipt evidence missing");
  assert(before.buildInfo.length > 0 && after.buildInfo.length > 0, "warm build info missing");
  assert.deepEqual(before.receipts, after.receipts, "primed receipt changed");
  assert.deepEqual(before.buildInfo, after.buildInfo, "primed build info changed");
}

function fileEvidence(root: string, path: string): FileEvidence {
  const data = readFileSync(path);
  return { path: relative(root, path).split(sep).join("/"), bytes: data.length, sha256: sha(data) };
}

export function inputInventory(root: string): FileEvidence[] {
  return readdirSync(root)
    .filter((name) => name.endsWith(".vue"))
    .sort()
    .map((name) => {
      const path = join(root, name);
      assert(lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink(), "unexpected SFC input");
      return fileEvidence(root, path);
    });
}

export function completeInputInventory(root: string): FileEvidence[] {
  const entries: FileEvidence[] = [];
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name),
        info = lstatSync(path);
      assert(!info.isSymbolicLink(), "unexpected input symlink");
      if (info.isDirectory()) walk(path);
      else {
        assert(info.isFile(), "unexpected non-file input");
        entries.push(fileEvidence(root, path));
      }
    }
  };
  walk(root);
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export interface BinaryIdentity {
  path: string;
  bytes: number;
  mtimeNs: string;
  sha256: string;
}
export function binaryIdentity(path: string): BinaryIdentity {
  const canonical = realpathSync(path),
    info = statSync(canonical, { bigint: true });
  return {
    path: canonical,
    bytes: Number(info.size),
    mtimeNs: info.mtimeNs.toString(),
    sha256: sha(readFileSync(canonical)),
  };
}
