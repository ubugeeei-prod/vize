/** Strict timed-cache schema admission follows complete physical raw custody. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import type { ObservationCache } from "./pr-performance-invocation-cache.ts";
import { fatalUtf8, jsonValue, object, strings } from "./tsrx-cli-schema.ts";
import {
  retainCacheSnapshot,
  RawCacheSnapshotError,
  type RawCacheFailure,
  type RawCacheSnapshot,
} from "./tsrx-observation/raw-cache-snapshot.ts";

export interface NativeCacheFile {
  root: string;
  path: string;
  bytes: number;
  sha256: string;
  key: string | null;
  native: boolean;
}
export function nativeCache(cache: ObservationCache, destination: string): NativeCacheFile[] {
  let snapshot: RawCacheSnapshot;
  try {
    snapshot = retainCacheSnapshot(cache, destination);
  } catch (error: unknown) {
    if (!(error instanceof RawCacheSnapshotError)) throw error;
    snapshot = error.snapshot;
  }
  return validateNativeSnapshot(snapshot, destination);
}

/** Interpret the already retained factory bytes without reading/copying originals again. */
export function validateNativeSnapshot(
  snapshot: RawCacheSnapshot,
  destination: string,
): NativeCacheFile[] {
  const failures: RawCacheFailure[] = [...snapshot.failures];
  assert(
    snapshot.complete || failures.length > 0,
    "incomplete raw snapshot must retain its failures",
  );
  const files: NativeCacheFile[] = [];
  for (const { root, path, data: bytes, sha256 } of snapshot.files) {
    if (!path.endsWith(".tsbuildinfo")) continue;
    try {
      const value: unknown = JSON.parse(fatalUtf8(bytes));
      object(value, "actual native cache must be JSON");
      let key: string | null = null;
      const native = !path.endsWith(".receipt.tsbuildinfo");
      if (!native) {
        assert(
          typeof value.key === "string" && value.key.length > 0,
          "native receipt key required",
        );
        key = value.key;
      } else {
        assert.equal(value.version, "7.0.2", "pinned Corsa buildinfo required");
        strings(value.fileNames, "native fileNames required");
        assert(value.fileNames.length > 0 && Array.isArray(value.fileInfos));
        assert.equal(value.fileInfos.length, value.fileNames.length);
        assert(
          Array.isArray(value.semanticDiagnosticsPerFile) &&
            value.semanticDiagnosticsPerFile.length > 0,
        );
        object(value.options, "native compiler options required");
        assert(jsonValue(value), "complete finite native buildinfo required");
      }
      files.push({ root, path, bytes: bytes.length, sha256, key, native });
    } catch (error: unknown) {
      failures.push({ root, path, stage: "validate", error });
    }
  }
  let nativeQualified = false;
  if (snapshot.complete && failures.length === 0) {
    try {
      requireNativeCache(files);
      nativeQualified = true;
    } catch {
      /* Empty fresh snapshots grant no native schema/receipt qualification. */
    }
  }
  try {
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(
      join(destination, "native-cache-retention.json"),
      JSON.stringify(
        {
          complete: snapshot.complete && failures.length === 0,
          rawRetentionComplete: snapshot.complete,
          validationComplete: snapshot.complete,
          nativeQualified,
          authority:
            "strict native schema and paired receipt only; no full packet or command-outcome admission",
          rawSnapshot: snapshot.reportPath,
          files,
          failures: failures.map(({ error, ...failure }) => ({
            ...failure,
            error: error instanceof Error ? error.message : String(error),
          })),
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  } catch (error: unknown) {
    failures.push({
      root: "snapshot",
      path: "native-cache-retention.json",
      stage: "report",
      error,
    });
  }
  if (failures.length === 1) throw failures[0]!.error;
  if (failures.length > 1)
    throw new AggregateError(
      failures.map((failure) => failure.error),
      "native cache retention/admission incomplete; original roots must be preserved",
    );
  return files;
}

export function requireNativeCache(files: ReturnType<typeof nativeCache>): void {
  const receipts = files.filter((file) => file.key !== null),
    native = files.filter((file) => file.native);
  assert(receipts.length > 0, "actual nonempty native receipt required");
  assert(native.length > 0, "actual Corsa buildinfo required");
  for (const receipt of receipts) {
    const infoPath = receipt.path.replace(/\.receipt\.tsbuildinfo$/u, ".tsbuildinfo");
    assert(
      native.some((file) => file.root === receipt.root && file.path === infoPath),
      "each receipt must own actual buildinfo",
    );
  }
}
