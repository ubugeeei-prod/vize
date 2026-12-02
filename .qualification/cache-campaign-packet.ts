import assert from "node:assert/strict";
import {
  exactKeys,
  jsonValue,
  natural,
  object,
  strings,
  type JsonObject,
} from "./cache-campaign-schema.ts";

export interface Packet {
  files: { file: string; diagnostics: string[] }[];
  programs: {
    root: ".";
    tsconfig: "tsconfig.json";
    compilerOptions: JsonObject;
    files: string[];
  }[];
  errorCount: number;
  warningCount: number;
  fileCount: number;
}

/** Keep duplicate diagnostics, every program option, and every reported file. */
export function packet(stdout: string | Uint8Array): Packet {
  const value: unknown = JSON.parse(
    typeof stdout === "string" ? stdout : Buffer.from(stdout).toString("utf8"),
  );
  object(value, "normal CLI packet must be an object");
  exactKeys(
    value,
    ["files", "programs", "errorCount", "warningCount", "fileCount"],
    "unknown normal CLI packet fields",
  );
  natural(value.fileCount, "invalid file count");
  natural(value.errorCount, "invalid error count");
  natural(value.warningCount, "invalid warning count");
  assert(
    Array.isArray(value.files) && value.fileCount === value.files.length,
    "reported file count differs",
  );
  let errors = 0,
    warnings = 0;
  const files = value.files
    .map((row: unknown) => {
      object(row, "diagnostic file must be an object");
      exactKeys(row, ["file", "diagnostics"], "unknown diagnostic packet fields");
      assert(typeof row.file === "string");
      strings(row.diagnostics, "diagnostics must be strings");
      for (const diagnostic of row.diagnostics) {
        if (diagnostic.startsWith("error:")) errors++;
        else if (diagnostic.startsWith("warning:")) warnings++;
        else assert.fail("unrecognized diagnostic severity");
      }
      return { file: row.file, diagnostics: row.diagnostics };
    })
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  assert.equal(new Set(files.map((row) => row.file)).size, files.length, "duplicate file entries");
  assert.equal(value.errorCount, errors, "diagnostic error count differs");
  assert.equal(value.warningCount, warnings, "diagnostic warning count differs");
  assert(
    Array.isArray(value.programs) && value.programs.length === 1,
    "one complete program required",
  );
  const program: unknown = value.programs[0];
  object(program, "program must be an object");
  exactKeys(
    program,
    ["root", "tsconfig", "compilerOptions", "files"],
    "unknown program packet fields",
  );
  assert.equal(program.root, ".");
  assert.equal(program.tsconfig, "tsconfig.json");
  strings(program.files, "program files must be strings");
  object(program.compilerOptions, "compiler options must be an object");
  assert(jsonValue(program.compilerOptions), "invalid program compiler options");
  const programFiles = [...program.files].sort();
  assert.deepEqual(
    programFiles,
    files.map((row) => row.file),
    "program/reported file coverage differs",
  );
  return {
    files,
    programs: [
      {
        root: ".",
        tsconfig: "tsconfig.json",
        compilerOptions: program.compilerOptions,
        files: programFiles,
      },
    ],
    errorCount: errors,
    warningCount: warnings,
    fileCount: files.length,
  };
}
