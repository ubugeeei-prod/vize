import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "../../npm/cli/node_modules/typescript/lib/typescript.js";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import { beforeVNodeFunctionPropsLeaf } from "../../tools/support/compat/content-mapper/vnode-function-props-leaf-transition.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const prefix = "tests/_fixtures/tooling/vnode-function-props-leaf";
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const consumer = read(`${prefix}/consumer.ts.txt`);
const reference = read(`${prefix}/reference.ts.txt`);
const vue = path.join(
  root,
  "node_modules/.pnpm/vue@3.6.0-beta.10_typescript@6.0.3/node_modules/vue",
);
const options: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  skipLibCheck: false,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  types: [],
};
function expected(text: string) {
  const starts = [
    text.indexOf("wrongCallback:"),
    text.indexOf("value: 1", text.indexOf("/* hybrid */")),
    text.indexOf("value: 1", text.indexOf("/* marker */")),
  ];
  assert.ok(starts.every((start) => start >= 0));
  return starts.map((start, index) => ({
    start,
    length: index === 0 ? "wrongCallback".length : "value".length,
    code: 2322,
    category: ts.DiagnosticCategory.Error,
    message: "Type 'number' is not assignable to type 'string'.",
  }));
}
function check(file: string, text: string, declaration?: string) {
  const program = ts.createProgram(declaration ? [file, declaration] : [file], options);
  const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    assert.equal(diagnostic.file?.fileName, file, "every authored or SDK error must be retained");
    return {
      start: diagnostic.start,
      length: diagnostic.length,
      code: diagnostic.code,
      category: diagnostic.category,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    };
  });
  assert.deepEqual(diagnostics, expected(text), "all diagnostics, exact source spans and messages");
  return program;
}

test("all three complete public entries preserve independent inference constructor and marker controls", (t) => {
  assert.equal(ts.version, "6.0.3");
  assert.equal(
    asRecord(parseJson(readFileSync(path.join(vue, "package.json"), "utf8"))).version,
    "3.6.0-beta.10",
  );
  const temporary = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-sdk-props-leaf-")));
  let passed = false;
  t.after(() => {
    if (passed) rmSync(temporary, { recursive: true, force: true });
  });
  const referenceFile = path.join(temporary, "reference.mts");
  writeFileSync(referenceFile, reference);
  check(referenceFile, reference);
  for (const before of [true, false]) {
    const abiText = before
      ? read(`${prefix}/before/helper-abi.json.txt`)
      : read("crates/vize/src/commands/content_mapper/helper-abi.json");
    const abi = asRecord(parseJson(abiText));
    const closure = new Set<string>();
    for (const value of asArray(abi.modules))
      for (const file of asArray(asRecord(value).files)) closure.add(asString(asRecord(file).path));
    const manifest = before
      ? read(`${prefix}/before/package.json.txt`)
      : read("npm/cli/package.json");
    for (const suffix of ["ts", "mts", "cts"]) {
      const project = path.join(temporary, `${before ? "before" : "after"}-${suffix}`);
      const packageRoot = path.join(project, "node_modules/vize");
      mkdirSync(packageRoot, { recursive: true });
      writeFileSync(path.join(project, "package.json"), '{"type":"module"}\n');
      writeFileSync(path.join(packageRoot, "package.json"), manifest);
      symlinkSync(vue, path.join(project, "node_modules/vue"), "dir");
      for (const file of closure) {
        const source = `npm/cli/${file}`;
        const text = before ? beforeVNodeFunctionPropsLeaf(source, read(source)) : read(source);
        mkdirSync(path.dirname(path.join(packageRoot, file)), { recursive: true });
        writeFileSync(path.join(packageRoot, file), text);
      }
      const specifier = suffix === "ts" ? "./node_modules/vize/virtual-ts.d.ts" : "vize/virtual-ts";
      const text = consumer.replace("@SDK@", specifier);
      const file = path.join(project, `consumer.${suffix}`);
      writeFileSync(file, text);
      const entry = path.join(packageRoot, `virtual-ts.d.${suffix}`);
      const resolved = ts.resolveModuleName(
        specifier,
        file,
        options,
        ts.sys,
        undefined,
        undefined,
        suffix === "cts" ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
      ).resolvedModule;
      assert.equal(resolved?.resolvedFileName, entry, `${suffix} exact public export selection`);
      // Include the selected entry as a root as the official ABI generator does:
      // TypeScript may otherwise redirect identical package identities to .d.ts.
      const program = check(file, text, entry);
      assert.ok(program.getSourceFile(entry), `${suffix} selected entry is fully checked`);
      const leaf = path.join(packageRoot, "virtual-ts-props.d.ts");
      assert.equal(!!program.getSourceFile(leaf), !before, "new leaf must be genuinely consumed");
      const module = asArray(abi.modules)
        .map((value) => asRecord(value))
        .find((value) => value.subpath === "./virtual-ts");
      assert.ok(module);
      for (const value of asArray(module.files)) {
        const name = asString(asRecord(value).path);
        if (name.startsWith("virtual-ts.d.") && name !== `virtual-ts.d.${suffix}`) continue;
        assert.ok(
          program.getSourceFile(path.join(packageRoot, name)),
          `complete SDK dependency ${name}`,
        );
      }
    }
  }
  passed = true;
});
