/** Retain each explicitly requested source output before interpreting any output. */
import fs from "node:fs";
import path from "node:path";
import { save, sha } from "./protocol.ts";
export const SHARED = "__vize_helpers.d.ts";
export function generatedRequests(files: string[]): string[] {
  return [...files, SHARED];
}
export function retainGenerated(
  project: string,
  files: string[],
  output: string,
): {
  source: string;
  relative: string;
  present: boolean;
  bytes?: number;
  sha256?: string;
}[] {
  const records = generatedRequests(files).map((source) => {
    const relative = source === SHARED ? SHARED : source + ".virtual.ts";
    const file = path.join(project, relative),
      target = path.join(output, "generated", relative);
    if (!fs.existsSync(file)) return { source, relative, present: false };
    const bytes = fs.readFileSync(file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: "wx" });
    return { source, relative, present: true, bytes: bytes.length, sha256: sha(bytes) };
  });
  save(path.join(output, "generated-inventory.json"), records);
  return records;
}
