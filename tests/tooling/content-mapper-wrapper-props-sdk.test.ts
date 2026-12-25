import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = path.join(
  root,
  "tests/_fixtures/differential/typechecker/installed-wrapper-props-14187",
);
const projection = fs.readFileSync(path.join(fixture, "Foo.tsx.txt"), "utf8");
const producer = JSON.parse(fs.readFileSync(path.join(fixture, "producer.json"), "utf8"));
assert.equal(createHash("sha256").update(projection).digest("hex"), producer.projectionSha256);

for (const [extension, declaration] of [
  ["ts", "ts"],
  ["mts", "mts"],
  ["cts", "cts"],
]) {
  test(`installed .d.${declaration} keeps lazy wrapper props and rejects invalid input (#14187)`, () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-wrapper-sdk-"));
    try {
      fs.mkdirSync(path.join(directory, "node_modules"));
      fs.writeFileSync(path.join(directory, "package.json"), '{"type":"module"}\n');
      for (const [name, target] of [
        ["vue", path.join(root, "cli/npm/vize/node_modules/vue")],
        ["vize", path.join(root, "cli/npm/vize")],
      ]) {
        fs.symlinkSync(
          target!,
          path.join(directory, "node_modules", name!),
          process.platform === "win32" ? "junction" : "dir",
        );
      }
      // Consume the complete frozen published SFC, never a handwritten model
      // of the generated component's constructor or metadata.
      fs.writeFileSync(path.join(directory, "Foo.tsx"), projection);
      const specifier =
        extension === "ts"
          ? path.join(root, "cli/npm/vize/virtual-ts.js").split(path.sep).join("/")
          : "vize/virtual-ts";
      const content = `import type { DefineComponent } from "vue";
import type { $ComponentRawProps } from ${JSON.stringify(specifier)};
import type Foo from "./Foo.js" with { "resolution-mode": "import" };
type LazyFoo = DefineComponent<{ hydrateOnIdle?: number | true }> & typeof Foo;
const valid: $ComponentRawProps<LazyFoo> = { hydrateOnIdle: true };
const validDelay: $ComponentRawProps<LazyFoo> = { hydrateOnIdle: 100 };
const wrong: $ComponentRawProps<LazyFoo> = { hydrateOnIdle: "bad" }; // error 2322
const unknown: $ComponentRawProps<LazyFoo> = { notAPropXyz: true }; // error 2353
type Required = DefineComponent<{ count: number }> & typeof Foo;
const count: $ComponentRawProps<Required> = { count: 1 };
const missing: $ComponentRawProps<Required> = {}; // error 2741
const wrongCount: $ComponentRawProps<Required> = { count: "bad" }; // error 2322
const plain: $ComponentRawProps<DefineComponent<{ count: number }>> = { count: 1 };
const plainWrong: $ComponentRawProps<DefineComponent<{ count: number }>> = { count: "bad" }; // error 2322
const override: $ComponentRawProps<LazyFoo, { count: number }> = { count: 1 };
const wrongOverride: $ComponentRawProps<LazyFoo, { count: number }> = { count: "bad" }; // error 2322
const unknownOverride: $ComponentRawProps<LazyFoo, unknown> = { arbitrary: true };
`;
      const file = path.join(directory, `app.${extension}`);
      fs.writeFileSync(file, content);
      const options: ts.CompilerOptions = {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        jsx: ts.JsxEmit.Preserve,
        types: [],
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
      };
      const program = ts.createProgram([file], options);
      const actual = ts.getPreEmitDiagnostics(program).map((diagnostic) => ({
        file: diagnostic.file?.fileName,
        line: diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start!).line,
        code: diagnostic.code,
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      }));
      const expected = content.split("\n").flatMap((text, line) => {
        const marker = /\/\/ error (\d+)/u.exec(text);
        return marker ? [{ file, line, code: Number(marker[1]) }] : [];
      });
      assert.deepEqual(
        actual.map(({ message: _, ...diagnostic }) => diagnostic),
        expected,
        JSON.stringify(actual),
      );
      const sdk = path.join(root, "cli/npm/vize", `virtual-ts.d.${declaration}`);
      assert.ok(program.getSourceFile(sdk), `checked the installed ${declaration} export`);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
