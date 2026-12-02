import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { sourceTypeFiles, write } from "./contract.ts";

const [root, configPath] = process.argv.slice(2);
assert.ok(root && configPath);
const require = createRequire(path.join(root, "npm/ui/package.json"));
const ts = require("typescript");
assert.equal(ts.version, "6.0.3");
const config = {
  extends: path.join(root, "tests/tsconfig.json"),
  compilerOptions: {
    lib: ["ES2024", "DOM", "DOM.Iterable"],
    typeRoots: [path.join(root, "node_modules/@types")],
  },
  files: sourceTypeFiles.map((file) => path.join(root, file)),
  include: [],
};
write(configPath, config);
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(configPath));
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
console.log(
  ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: (file: string) => file,
    getCurrentDirectory: () => root,
    getNewLine: () => "\n",
  }),
);
write(`${configPath}.result.json`, {
  version: ts.version,
  files: config.files,
  diagnostics: diagnostics.length,
});
process.exitCode = diagnostics.length === 0 ? 0 : 1;
