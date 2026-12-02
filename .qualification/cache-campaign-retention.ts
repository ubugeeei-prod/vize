/** Retain the very buffer that supplies each snapshot hash; never reopen its source. */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { object, sha } from "./cache-campaign-schema.ts";
import type { CacheWitness } from "./cache-campaign-cache.ts";

export interface BlobReference {
  bytes: number;
  sha256: string;
  blob: string;
  retentionError?: string;
}
export interface RetainedBinary extends BlobReference {
  label: "base" | "head" | "corsa";
  path: string;
  mtimeNs: string;
  mode: number;
  format: "ELF" | "test-loader" | "other";
}

export class RetentionStore {
  readonly output: string;
  private refusals = 0;
  constructor(output: string) {
    this.output = resolve(output);
  }

  put(data: Uint8Array): BlobReference {
    const bytes = data.byteLength,
      hash = sha(data);
    const blob = `retained/blobs/sha256/${hash}`;
    const path = join(this.output, blob);
    mkdirSync(dirname(path), { recursive: true });
    assert.equal(
      realpathSync(dirname(path)),
      join(realpathSync(this.output), "retained", "blobs", "sha256"),
      "retention parent contains a symlink",
    );
    if (!lstatSync(path, { throwIfNoEntry: false }))
      writeFileSync(path, data, { flag: "wx", mode: 0o444 });
    const info = lstatSync(path);
    if (info.isFile() && !info.isSymbolicLink()) {
      const retained = readFileSync(path);
      if (retained.byteLength === bytes && sha(retained) === hash)
        return { bytes, sha256: hash, blob };
    }
    // Preserve the observed buffer even when an existing content-addressed slot is corrupt.
    const refusal = `retained/refusals/${hash}-${this.refusals++}`;
    mkdirSync(dirname(join(this.output, refusal)), { recursive: true });
    writeFileSync(join(this.output, refusal), data, { flag: "wx", mode: 0o444 });
    return {
      bytes,
      sha256: hash,
      blob: refusal,
      retentionError: "existing content-addressed blob has wrong bytes/type",
    };
  }
}

export interface ManifestReference {
  path: string;
  bytes: number;
  sha256: string;
}
export function retainWitnessManifest(
  store: RetentionStore,
  rawDir: string,
  stage: "before" | "after",
  root: string,
  witness: CacheWitness,
): ManifestReference {
  assert(
    resolve(rawDir).startsWith(`${store.output}${sep}`),
    "witness manifest must belong to retention owner",
  );
  const path = join(rawDir, `witness-${stage}.json`);
  const data = Buffer.from(`${JSON.stringify({ schema: 1, root, witness }, null, 2)}\n`);
  writeFileSync(path, data, { flag: "wx" });
  return {
    path: relative(store.output, path).split(sep).join("/"),
    bytes: data.byteLength,
    sha256: sha(data),
  };
}
export function verifyWitnessRetention(output: string, witness: CacheWitness): void {
  assert.equal(witness.invalid, undefined, "invalid witness was retained but cannot qualify");
  for (const entry of [...witness.receipts, ...witness.buildInfo]) {
    assert(entry.bytes > 0, "empty build-info evidence cannot qualify");
    assert(typeof entry.blob === "string", "cache witness actual bytes were not retained");
    verifyBlob(output, { ...entry, blob: entry.blob });
  }
  for (const entry of witness.receipts) {
    assert(typeof entry.blob === "string");
    const receipt: unknown = JSON.parse(readFileSync(join(output, entry.blob), "utf8"));
    object(receipt, "retained receipt must be an object");
    assert.equal(receipt.key, entry.key, "retained receipt key differs from manifest");
  }
}

export function verifyBlob(output: string, reference: BlobReference): void {
  assert.equal(reference.retentionError, undefined, "retention refused the observed bytes");
  assert(/^[a-f0-9]{64}$/u.test(reference.sha256));
  assert.equal(
    reference.blob,
    `retained/blobs/sha256/${reference.sha256}`,
    "unowned blob reference",
  );
  assert(
    Number.isSafeInteger(reference.bytes) && reference.bytes >= 0,
    "invalid retained byte count",
  );
  const path = join(resolve(output), reference.blob),
    info = lstatSync(path);
  assert(info.isFile() && !info.isSymbolicLink(), "retained blob must be a regular file");
  assert.equal(
    realpathSync(path),
    join(realpathSync(output), reference.blob),
    "retained blob escaped through a symlink",
  );
  const bytes = readFileSync(path);
  assert.equal(bytes.byteLength, reference.bytes, "retained blob length changed");
  assert.equal(sha(bytes), reference.sha256, "retained blob bytes changed");
}

export function retainBinary(
  store: RetentionStore,
  source: string,
  label: RetainedBinary["label"],
): RetainedBinary {
  const path = realpathSync(source),
    before = statSync(path, { bigint: true });
  const data = readFileSync(path);
  const retained = store.put(data);
  const after = statSync(path, { bigint: true });
  assert.equal(after.size, before.size, "binary changed during snapshot");
  assert.equal(after.mtimeNs, before.mtimeNs, "binary changed during snapshot");
  assert.equal(BigInt(data.byteLength), after.size, "binary snapshot is incomplete");
  const format = data.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
    ? "ELF"
    : data.subarray(0, 2).toString("utf8") === "#!"
      ? "test-loader"
      : "other";
  return {
    ...retained,
    label,
    path,
    mtimeNs: after.mtimeNs.toString(),
    mode: Number(after.mode & 0o777n),
    format,
  };
}

export function verifyNormalBinaries(
  output: string,
  binaries: readonly RetainedBinary[],
  corsaSha256: string,
): void {
  assert.deepEqual(binaries.map((binary) => binary.label).sort(), ["base", "corsa", "head"]);
  for (const binary of binaries) {
    verifyBlob(output, binary);
    assert.equal(binary.format, "ELF", "normal production executables must be retained ELF bytes");
    const bytes = readFileSync(join(output, binary.blob));
    assert(
      bytes.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])),
      "retained executable is not ELF",
    );
    if (binary.label === "corsa")
      assert.equal(binary.sha256, corsaSha256, "retained Corsa pin changed");
    assert(
      bytes.length >= 64 && bytes[4] === 2 && bytes[5] === 1 && bytes[6] === 1,
      "normal ELF must have the pinned Linux x64 header",
    );
    assert(
      [2, 3].includes(bytes.readUInt16LE(16)) &&
        bytes.readUInt16LE(18) === 62 &&
        bytes.readUInt32LE(20) === 1 &&
        bytes.readUInt16LE(52) === 64,
      "normal ELF header is incomplete or incompatible",
    );
  }
}
