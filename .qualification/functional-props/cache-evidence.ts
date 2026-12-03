/** Retain every native cache member before interpreting any member. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { array, fatalUtf8, object, parseJson, save, sha, string } from "./protocol.ts";
import { nativeSemanticState } from "./native-semantic-state.ts";
import type { NativeSemanticState } from "./native-semantic-state.ts";
import type { Witness } from "./protocol.ts";
import { retainNativeInputs, verifyNativeSourceContext } from "./native-source-evidence.ts";
import type { NativeCheckContext } from "./native-source-evidence.ts";
import { captureCacheFile, captureDirectory, refuseCapture } from "./cache-capture.ts";
import type { CaptureAttempt, CaptureJournal } from "./cache-capture.ts";
export interface RetainedCacheFile {
  path: string;
  original: string;
  retained: string;
  bytes: number;
  sha256: string;
  data: Buffer;
}
export interface RetainedCache {
  root: string;
  evidence: string;
  files: RetainedCacheFile[];
  inputs: RetainedCacheFile[];
  attempts: CaptureAttempt[];
  issues: string[];
}
export interface NativeBuildInfo {
  raw: Record<string, unknown>;
  fileNames: string[];
  fileInfos: unknown[];
  semanticState: NativeSemanticState;
}
export interface ValidatedCache {
  witness: Witness;
  programs: { entry: RetainedCacheFile; program: NativeBuildInfo; sourceContext?: unknown }[];
  receipts: { entry: RetainedCacheFile; key: string; buildInfo: string }[];
}
/** No UTF-8 decoding, JSON parsing, hash expectation, or schema checks in this pass. */
export function retainNativeCache(root: string, evidence: string): RetainedCache {
  const files: RetainedCacheFile[] = [];
  const journal: CaptureJournal = { attempts: [], issues: [] };
  const walk = (directory: string): void => {
    for (const entry of captureDirectory(directory, journal)) {
      const original = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(original);
      else if (entry.name.endsWith(".tsbuildinfo")) {
        const captured = captureCacheFile(root, original, evidence, "native", journal);
        if (captured) files.push(captured);
      }
    }
  };
  try {
    const stat = fs.lstatSync(root);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("physical cache root required");
    walk(root);
  } catch (error: unknown) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      refuseCapture(journal, { path: root, kind: "directory" }, error);
  }
  const inputs = retainNativeInputs(root, evidence, files, journal);
  // This index is also present when the first JSON/schema validation fails.
  save(path.join(evidence, "retained-cache.json"), {
    root,
    files: files.map(({ data: _data, ...entry }) => entry),
    inputs: inputs.map(({ data: _data, ...entry }) => entry),
    validationStarted: false,
    attempts: journal.attempts,
    issues: journal.issues,
  });
  return { root, evidence, files, inputs, ...journal };
}
/** Call after the complete cache collection has been retained. */
export function nativeBuildInfo(data: Uint8Array): NativeBuildInfo {
  const raw = object(parseJson(fatalUtf8(data)));
  assert.equal(raw.version, "7.0.2", "pinned Corsa7.0.2 build-info required");
  const fileNames = array(raw.fileNames).map(string),
    fileInfos = array(raw.fileInfos);
  assert.ok(
    fileNames.length > 0 && fileNames.every((name) => name.length > 0),
    "nonempty native fileNames required",
  );
  assert.equal(fileNames.length, fileInfos.length, "native fileNames/fileInfos length mismatch");
  assert.equal(new Set(fileNames).size, fileNames.length, "duplicate native fileNames");
  for (const info of fileInfos) {
    const version = typeof info === "string" ? info : string(object(info).version);
    assert.ok(version.length > 0, "native content version required");
  }
  const semanticState = nativeSemanticState(raw, fileNames.length);
  return { raw, fileNames, fileInfos, semanticState };
}
export function validateNativeCache(
  retained: RetainedCache,
  allowEmpty = false,
  context?: NativeCheckContext,
): ValidatedCache {
  assert.deepEqual(
    retained.issues,
    [],
    "complete eligible cache collection required; originals preserved",
  );
  const result: ValidatedCache = {
    witness: { receipts: [], buildInfo: [] },
    programs: [],
    receipts: [],
  };
  for (const entry of retained.files) {
    const { path: relative, bytes, sha256, data } = entry;
    // The retained bytes themselves must still be the bytes interpreted below.
    const copy = fs.readFileSync(entry.retained);
    assert.equal(copy.length, bytes);
    assert.equal(sha(copy), sha256);
    assert.deepEqual(copy, data);
    const row = { path: relative, bytes, sha256 };
    if (relative.endsWith(".receipt.tsbuildinfo")) {
      const key = string(object(parseJson(fatalUtf8(data))).key);
      assert.ok(key.trim().length > 0, "nonempty native receipt key required");
      result.witness.receipts.push({ ...row, key });
      result.receipts.push({
        entry,
        key,
        buildInfo: relative.replace(/\.receipt\.tsbuildinfo$/u, ".tsbuildinfo"),
      });
    } else {
      const program = nativeBuildInfo(data);
      if (program.semanticState.kind === "unchanged-clean")
        assert.ok(context, "clean native state requires complete checked packet/source context");
      const sourceContext = context
        ? verifyNativeSourceContext(entry, program, retained.inputs, context)
        : undefined;
      result.programs.push({ entry, program, sourceContext });
      result.witness.buildInfo.push(row);
    }
  }
  if (allowEmpty && retained.files.length === 0) return result;
  assert.ok(result.receipts.length > 0, "actual nonempty native receipt required");
  assert.ok(result.programs.length > 0, "actual Corsa build-info required");
  for (const receipt of result.receipts)
    assert.ok(
      result.programs.some((program) => program.entry.path === receipt.buildInfo),
      "each receipt must own matching actual build-info in the same cache root",
    );
  for (const program of result.programs)
    assert.equal(
      result.receipts.filter((receipt) => receipt.buildInfo === program.entry.path).length,
      1,
      "each actual build-info requires exactly one paired receipt",
    );
  save(path.join(retained.evidence, "validated-native-context.json"), {
    witness: result.witness,
    programs: result.programs.map(({ entry, program, sourceContext }) => ({
      path: entry.path,
      sha256: entry.sha256,
      bytes: entry.bytes,
      semanticState: program.semanticState,
      raw: program.raw,
      sourceContext,
    })),
  });
  return result;
}
