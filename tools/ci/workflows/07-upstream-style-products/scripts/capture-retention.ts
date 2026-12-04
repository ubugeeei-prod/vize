import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha, type Json } from "./literal-style-io.ts";

/** A producer failure stays primary; successful work requires both retained files. */
export function runWithRetainedCapture(
  work: () => unknown,
  capture: string,
  artifacts: string,
): Buffer {
  // Never erase a prior attempt or relabel its bytes as current evidence.
  for (const path of [
    capture,
    join(artifacts, "native-capture.raw.json"),
    join(artifacts, "native-capture.file.json"),
  ]) {
    let absent = false;
    try {
      lstatSync(path);
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      )
        absent = true;
      else throw error;
    }
    if (!absent)
      throw new Error("Capture attempt requires fresh paths; prior evidence preserved: " + path);
  }
  const receipt = (value: Json): void =>
    writeFileSync(
      join(artifacts, "native-capture.file.json"),
      JSON.stringify(value, null, 2) + "\n",
      { flag: "wx" },
    );
  let producer: { ok: true } | { ok: false; error: unknown };
  try {
    work();
    producer = { ok: true };
  } catch (error: unknown) {
    producer = { ok: false, error };
  }
  let retention: { ok: true; raw: Buffer } | { ok: false; error: unknown };
  try {
    if (!lstatSync(capture).isFile()) throw new Error("Current capture must be a regular file");
    const raw = readFileSync(capture);
    writeFileSync(join(artifacts, "native-capture.raw.json"), raw, { flag: "wx" });
    receipt({
      bytes: raw.length,
      sha256: sha(raw),
      producerStatusFile: "native-capture.status.json",
      producerErrorPreserved: !producer.ok,
    });
    retention = { ok: true, raw };
  } catch (error: unknown) {
    retention = { ok: false, error };
    try {
      receipt({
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
