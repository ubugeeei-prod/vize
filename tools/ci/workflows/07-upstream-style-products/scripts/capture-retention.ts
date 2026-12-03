import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha, writeJson } from "./literal-style-io.ts";

/** A producer failure stays primary; successful work requires both retained files. */
export function runWithRetainedCapture(
  work: () => unknown,
  capture: string,
  artifacts: string,
): Buffer {
  let producer: { ok: true } | { ok: false; error: unknown };
  try {
    work();
    producer = { ok: true };
  } catch (error: unknown) {
    producer = { ok: false, error };
  }
  let retention: { ok: true; raw: Buffer } | { ok: false; error: unknown };
  try {
    const raw = readFileSync(capture);
    writeFileSync(join(artifacts, "native-capture.raw.json"), raw);
    writeJson(join(artifacts, "native-capture.file.json"), {
      bytes: raw.length,
      sha256: sha(raw),
      producerStatusFile: "native-capture.status.json",
      producerErrorPreserved: !producer.ok,
    });
    retention = { ok: true, raw };
  } catch (error: unknown) {
    retention = { ok: false, error };
    try {
      writeJson(join(artifacts, "native-capture.file.json"), {
        retentionFailed: true,
        error: error instanceof Error ? error.message : String(error),
        producerErrorPreserved: !producer.ok,
      });
    } catch {
      try {
        process.stderr.write("Native capture retention and fallback receipt both failed\n");
      } catch {
        // Reporting cannot replace either original failure.
      }
    }
  }
  if (!producer.ok) throw producer.error;
  if (!retention.ok) throw retention.error;
  return retention.raw;
}
