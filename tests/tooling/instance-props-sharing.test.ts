import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const directory = path.join(root, "tests/_fixtures/tooling/instance-props-sharing");
const oracle = readFileSync(path.join(directory, "contract.ts.txt"), "utf8");

function diagnostics(extension: string, boxedComponent = false) {
  const file = path.join(directory, "consumer.mts");
  const entry = path.join(root, `cli/npm/vize/virtual-ts.d.${extension}`);
  const relative = path.relative(directory, entry).split(path.sep).join("/");
  const source = oracle.replace('"#sdk-entry"', JSON.stringify(relative));
  const normalize = (name: string) => path.resolve(name).split(path.sep).join("/");
  const consumerPath = normalize(file);
  const predicatePath = normalize(path.join(root, "cli/npm/vize/virtual-ts-instance-props.d.ts"));
  let mutationApplied = false;
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    allowImportingTsExtensions: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.Preserve,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.fileExists = (name) => normalize(name) === consumerPath || exists(name);
  host.readFile = (name) => {
    if (normalize(name) === consumerPath) return source;
    const original = read(name);
    if (!boxedComponent || normalize(name) !== predicatePath || !original) return original;
    const parsed = ts.createSourceFile(entry, original, ts.ScriptTarget.Latest, true);
    const declaration = parsed.statements.find(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === "$UsageInstanceProps",
    );
    assert.ok(declaration);
    const before = declaration.getText(parsed);
    const after = before.replace(/NoInfer<C> extends (\{[^}]+\})/u, "[C] extends [$1]");
    assert.notEqual(after, before);
    mutationApplied = true;
    return original.replace(before, after);
  };
  const errors = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  if (boxedComponent) {
    assert.equal(mutationApplied, true, "the actual private predicate was mutated");
    assert.ok(
      errors.every(
        (error) =>
          error.code === 2344 && error.file && normalize(error.file.fileName) === consumerPath,
      ),
    );
  }
  return errors;
}

for (const extension of ["ts", "mts", "cts"]) {
  test(`shared instance props preserve 156 concrete contracts through .d.${extension}`, () => {
    const errors = diagnostics(extension);
    assert.deepEqual(
      errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")),
      [],
    );
  });
}

test("the same oracle refuses a boxed any-component conditional", () => {
  const errors = diagnostics("ts", true);
  assert.ok(errors.some((error) => error.code === 2344));
});
