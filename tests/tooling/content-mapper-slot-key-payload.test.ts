import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";

for (const extension of ["ts", "mts", "cts"]) {
  test(`the public ${extension} computed-key helper keeps generic rows and rejects missing members`, () => {
    const sdk = path.resolve(import.meta.dirname, `../../cli/npm/vize/virtual-ts.d.${extension}`);
    const filename = path.resolve(import.meta.dirname, "slot-key-probe.ts");
    const text = [
      `import type { $SlotPayloadForKey } from ${JSON.stringify(sdk.split(path.sep).join("/"))};`,
      'type Slots<T> = { "name-cell": (props: { row: T }) => void };',
      'type Missing = $SlotPayloadForKey<Slots<{ name: string }>, "absent">;',
      "declare const missing: Missing;",
      "const impossible: never = missing;",
      'function read<T extends { name: string }>(value: $SlotPayloadForKey<Slots<T>, "name-cell">) {',
      "  const name: string = value.row.name;",
      "  value.row.missing;",
      "  return name;",
      "}",
    ].join("\n");
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      types: [],
    };
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile.bind(host);
    host.getSourceFile = (file, language, ...rest) =>
      file === filename
        ? ts.createSourceFile(file, text, language, true)
        : read(file, language, ...rest);
    const program = ts.createProgram([filename], options, host);
    const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => {
      const position = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start!);
      return {
        file: diagnostic.file?.fileName,
        code: diagnostic.code,
        category: diagnostic.category,
        line: position && position.line + 1,
        column: position && position.character + 1,
        length: diagnostic.length,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      };
    });
    assert.deepEqual(diagnostics, [
      {
        file: filename,
        code: 2339,
        category: ts.DiagnosticCategory.Error,
        line: 8,
        column: 13,
        length: 7,
        message: "Property 'missing' does not exist on type 'T'.",
      },
    ]);
  });
}
