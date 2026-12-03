import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "./state.ts";
export const controlNames = [
  "artifact reader hashes all payloads before staging one actual inert ELF",
  "artifact ZIP names duplicate directories trailing bytes and CRC substitutions refuse",
  "artifact tar traversal duplicates links and malformed UTF8 retain refusal rather than partial credit",
  "reader resource ceilings and expired work refuse without consuming failure-report reserve",
  "HTTP raw statuses precede fatal decode and one exact ZIP transfer never retries or leaks a signed URL",
  "five immutable producer policies refuse expired wrong-run and cross-source artifact metadata",
  "actual ELF file layout text bytes and all three historical address refusals stay exact",
  "pure wire custody refuses zero tests changed copies and source images while production rejects fixture authority",
  "tar opt-in complete EOF preserves default first-zero behavior and valid retained payloads",
  "tar chunk observation hashes a payload above V8 string capacity with bounded memory and no retained body",
  "tar complete EOF refuses truncated headers bodies padding terminators and corrupt gzip trailers",
  "tar strict PAX and GNU long names retain metadata while duplicate keys and dangling extensions refuse",
  "tar payload hooks propagate refusal and report empty files and directories exactly once",
] as const;
export function requireControls(bytes: Uint8Array): void {
  const lines = decode(bytes).split(/\r?\n/u);
  assert.deepEqual(
    lines.filter((line) => /^(?:not )?ok \d+/u.test(line)),
    controlNames.map((name, index) => `ok ${index + 1} - ${name}`),
  );
  for (const expected of [
    "1..13",
    "# tests 13",
    "# pass 13",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
  ])
    assert.equal(
      lines.filter((line) => line === expected).length,
      1,
      `missing/duplicate ${expected}`,
    );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [path, ...extra] = process.argv.slice(2);
  assert(path && extra.length === 0);
  requireControls(readFileSync(path));
}
