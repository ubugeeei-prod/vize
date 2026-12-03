/** Validate the entire clean program before any supplementary timing starts. */
import assert from "node:assert/strict";
import { checkPacket } from "../tools/benchmarks/scripts/pr-performance-observation-check.ts";

export const cleanFiles = [
  ...Array.from({ length: 1000 }, (_, index) => `Component${String(index).padStart(4, "0")}.vue`),
  "main.ts",
].sort();

export function validateCleanPacket(stdout: string): Record<string, unknown> {
  const complete: unknown = JSON.parse(stdout);
  assert(complete && typeof complete === "object" && !Array.isArray(complete));
  assert.deepEqual(Object.keys(complete).sort(), [
    "errorCount",
    "fileCount",
    "files",
    "programs",
    "warningCount",
  ]);
  const packet = checkPacket(stdout);
  assert.equal(packet.fileCount, 1001);
  assert.equal(packet.errorCount, 0);
  assert.equal(packet.warningCount, 0);
  assert.deepEqual(packet.files.map((file) => file.file).sort(), cleanFiles);
  assert("programs" in complete && Array.isArray(complete.programs));
  assert.equal(complete.programs.length, 1);
  const program: unknown = complete.programs[0];
  assert(program && typeof program === "object" && !Array.isArray(program));
  assert("root" in program && program.root === ".");
  assert("tsconfig" in program && program.tsconfig === "tsconfig.json");
  assert(
    "compilerOptions" in program &&
      program.compilerOptions &&
      typeof program.compilerOptions === "object" &&
      !Array.isArray(program.compilerOptions),
  );
  assert("files" in program && Array.isArray(program.files));
  assert(program.files.every((file: unknown) => typeof file === "string"));
  assert.deepEqual([...program.files].sort(), cleanFiles);
  return complete as Record<string, unknown>;
}
