import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";
import { type BlobReference, type RetentionStore } from "./cache-campaign-retention.ts";

export interface FileEvidence {
  path: string;
  bytes: number;
  sha256: string;
  blob?: string;
  retentionError?: string;
}
interface ReceiptEvidence extends FileEvidence {
  key: string;
}
export interface CacheWitness {
  receipts: ReceiptEvidence[];
  buildInfo: FileEvidence[];
  invalid?: string[];
}

export function cacheWitness(root: string, store?: RetentionStore): CacheWitness {
  const receipts: ReceiptEvidence[] = [],
    buildInfo: FileEvidence[] = [];
  const invalid: string[] = [];
  const walk = (directory: string): void => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name),
        info = lstatSync(path);
      if (info.isSymbolicLink()) {
        if (name.endsWith(".tsbuildinfo"))
          invalid.push(`${relative(root, path)}: build-info symlinks cannot qualify`);
        continue;
      }
      if (info.isDirectory()) walk(path);
      else if (info.isFile() && name.endsWith(".tsbuildinfo")) {
        const data = readFileSync(path);
        const retained: Partial<BlobReference> = store ? store.put(data) : {};
        const record: FileEvidence = {
          path: relative(root, path).split(sep).join("/"),
          bytes: data.length,
          sha256: sha(data),
          ...retained,
        };
        if (data.byteLength === 0) invalid.push(`${record.path}: empty build-info file`);
        if (record.retentionError) invalid.push(`${record.path}: ${record.retentionError}`);
        if (name.endsWith(".receipt.tsbuildinfo")) {
          let key = "";
          try {
            const receipt: unknown = JSON.parse(data.toString("utf8"));
            object(receipt, "cache receipt must be an object");
            assert(typeof receipt.key === "string" && receipt.key.length > 0, "empty receipt key");
            key = receipt.key;
          } catch (error: unknown) {
            invalid.push(
              `${record.path}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          receipts.push({ ...record, key });
        } else buildInfo.push(record);
      }
    }
  };
  if (existsSync(root)) walk(root);
  return invalid.length ? { receipts, buildInfo, invalid } : { receipts, buildInfo };
}

export function stableReceipts(before: CacheWitness, after: CacheWitness): void {
  assert.equal(before.invalid, undefined, "invalid warm witness");
  assert.equal(after.invalid, undefined, "invalid warm witness");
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
