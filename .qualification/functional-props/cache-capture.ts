/** Every eligible file/directory gets an attempted outcome before any cache admission. */
import fs from "node:fs";
import path from "node:path";
import { sha } from "./protocol.ts";
import type { RetainedCacheFile } from "./cache-evidence.ts";
export interface CaptureAttempt {
  path: string;
  kind: "directory" | "native" | "generated-input";
  outcome: "visited" | "retained" | "refused";
  error?: string;
}
export interface CaptureJournal {
  attempts: CaptureAttempt[];
  issues: string[];
}
export function refuseCapture(
  journal: CaptureJournal,
  entry: Omit<CaptureAttempt, "outcome" | "error">,
  caught: unknown,
): void {
  const error = caught instanceof Error ? caught.message : String(caught);
  journal.attempts.push({ ...entry, outcome: "refused", error });
  journal.issues.push(`${entry.path}: ${error}`);
}
export function captureDirectory(directory: string, journal: CaptureJournal): fs.Dirent[] {
  try {
    const entries = fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    journal.attempts.push({ path: directory, kind: "directory", outcome: "visited" });
    return entries;
  } catch (error: unknown) {
    refuseCapture(journal, { path: directory, kind: "directory" }, error);
    return [];
  }
}
export function captureCacheFile(
  root: string,
  original: string,
  evidence: string,
  kind: "native" | "generated-input",
  journal: CaptureJournal,
): RetainedCacheFile | undefined {
  try {
    const stat = fs.lstatSync(original);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error("eligible cache input is not a regular physical file");
    const data = fs.readFileSync(original),
      relative = path.relative(root, original);
    const retained = path.join(
      evidence,
      kind === "native" ? "raw-build-info" : "raw-native-inputs",
      relative,
    );
    fs.mkdirSync(path.dirname(retained), { recursive: true });
    fs.writeFileSync(retained, data, { flag: "wx" });
    journal.attempts.push({ path: original, kind, outcome: "retained" });
    return { path: relative, original, retained, data, bytes: data.length, sha256: sha(data) };
  } catch (error: unknown) {
    refuseCapture(journal, { path: original, kind }, error);
    return undefined;
  }
}
