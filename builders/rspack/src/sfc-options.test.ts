import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { packageRoot } from "./test/helpers.ts";

void test("published Rspack and Rsbuild declarations accept the same SFC compiler options", () => {
  const program = ts.createProgram([path.join(packageRoot, "test/sfc-options.mts")], {
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const errors = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")),
    [],
  );
});
