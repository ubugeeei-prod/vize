/**
 * Checks a `sha256sum` list recorded before the role folders against the live
 * sources: each listed path is read where it lives now, as the records know it.
 *
 * Usage: node .x/support/github/check-recorded-sha256.ts <list.sha256>
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { commandArguments, isEntrypoint, runEntrypoint } from "../command-runtime.ts";
import { recordedBytes, roleFolderPath } from "../role-move-source.ts";

export function main([list]: readonly string[]): number {
  if (!list) throw new Error("expected a sha256sum list");
  let failed = 0;
  for (const line of readFileSync(list, "utf8").split("\n")) {
    const match = /^([0-9a-f]{64}) [ *](.+)$/u.exec(line);
    if (!match) {
      if (line) throw new Error(`not a sha256sum line: ${line}`);
      continue;
    }
    const [, expected, recorded] = match;
    const path = roleFolderPath(recorded!);
    const actual = createHash("sha256")
      .update(recordedBytes(path, readFileSync(path)))
      .digest("hex");
    const ok = actual === expected;
    if (!ok) failed++;
    console.log(`${path}: ${ok ? "OK" : "FAILED"}`);
  }
  return failed === 0 ? 0 : 1;
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => main(commandArguments()));
