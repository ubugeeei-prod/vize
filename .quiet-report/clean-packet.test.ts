import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFiles, validateCleanPacket } from "./clean-packet.ts";

const valid = () => ({
  errorCount: 0,
  warningCount: 0,
  fileCount: 1001,
  files: cleanFiles.map((file) => ({ file, diagnostics: [] as string[] })),
  programs: [{ root: ".", tsconfig: "tsconfig.json", compilerOptions: {}, files: [...cleanFiles] }],
});
test("clean preflight retains the complete public packet", () => {
  const packet = valid();
  assert.deepEqual(validateCleanPacket(JSON.stringify(packet)), packet);
});
test("clean preflight refuses length-shaped program objects", () => {
  const packet = valid();
  Object.assign(packet, { programs: { length: 1, 0: packet.programs[0] } });
  assert.throws(() => validateCleanPacket(JSON.stringify(packet)));
});
test("clean preflight refuses length-shaped file strings", () => {
  const packet = valid();
  Object.assign(packet.programs[0]!, { files: "x".repeat(1001) });
  assert.throws(() => validateCleanPacket(JSON.stringify(packet)));
});
test("clean preflight refuses nonstring or duplicate program members", () => {
  for (const last of [{ file: "main.ts" }, "Component0000.vue"]) {
    const packet = valid();
    Object.assign(packet.programs[0]!, { files: [...cleanFiles.slice(0, -1), last] });
    assert.throws(() => validateCleanPacket(JSON.stringify(packet)));
  }
});
test("clean preflight refuses the original thousand import errors", () => {
  const packet = valid();
  packet.errorCount = 1000;
  packet.files.find((file) => file.file === "main.ts")!.diagnostics = cleanFiles
    .filter((file) => file.endsWith(".vue"))
    .map(
      (file, index) =>
        `error:${index + 1}:27 [TS2307] Cannot find module './${file}' or its corresponding type declarations.`,
    );
  assert.throws(() => validateCleanPacket(JSON.stringify(packet)));
});
