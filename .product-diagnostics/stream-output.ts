/** Opaque diagnostics retain all bytes without constructing a whole-output string. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readFileSync } from "node:fs";
import { sha, utf8 } from "./contract.ts";
export interface StreamDigest {
  bytes: number;
  sha256: string;
  utf8Valid: boolean;
  utf8Error: string | null;
}
export interface StreamImage extends StreamDigest {
  path: string;
}
export const protocolTextLimitBytes = 16 * 1024 * 1024;
export async function scanChunks(
  chunks: AsyncIterable<Uint8Array>,
  deadlineMs: number,
): Promise<StreamDigest> {
  assert(Number.isSafeInteger(deadlineMs) && Date.now() < deadlineMs);
  const hash = createHash("sha256"),
    decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let bytes = 0,
    utf8Error: string | null = null;
  for await (const chunk of chunks) {
    assert(Date.now() < deadlineMs, "stream scan reached the original work deadline");
    bytes += chunk.byteLength;
    assert(Number.isSafeInteger(bytes));
    hash.update(chunk);
    if (utf8Error === null)
      try {
        decoder.decode(chunk, { stream: true });
      } catch (error: unknown) {
        utf8Error = error instanceof Error ? error.message : String(error);
      }
  }
  assert(Date.now() < deadlineMs, "stream scan reached the original work deadline");
  if (utf8Error === null)
    try {
      decoder.decode();
    } catch (error: unknown) {
      utf8Error = error instanceof Error ? error.message : String(error);
    }
  // Even invalid UTF8 retains the COMPLETE byte hash before its caller refuses.
  return { bytes, sha256: hash.digest("hex"), utf8Valid: utf8Error === null, utf8Error };
}
export async function scanFile(path: string, deadlineMs: number): Promise<StreamImage> {
  const before = lstatSync(path, { bigint: true });
  assert(before.isFile() && !before.isSymbolicLink());
  const result = await scanChunks(createReadStream(path, { highWaterMark: 64 * 1024 }), deadlineMs);
  const after = lstatSync(path, { bigint: true });
  for (const key of ["dev", "ino", "size", "mtimeNs"] as const)
    assert.equal(after[key], before[key], "raw stream changed during scan");
  assert.equal(BigInt(result.bytes), before.size);
  return { path, ...result };
}
export function requireUtf8(image: StreamDigest): void {
  assert.equal(image.utf8Valid, true, `raw stream is not complete UTF8: ${image.utf8Error}`);
  assert.equal(image.utf8Error, null);
}
export function protocolText(image: StreamImage): string {
  requireUtf8(image);
  assert(
    image.bytes <= protocolTextLimitBytes,
    "protocol text exceeds its declared16MiB materialization bound; complete raw remains retained",
  );
  const bytes = readFileSync(image.path);
  assert.equal(bytes.length, image.bytes);
  assert.equal(sha(bytes), image.sha256);
  return utf8(bytes);
}
