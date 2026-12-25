import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { format } from "oxfmt";
import ts from "typescript";

const names = ["$UsageInstanceRawProps", "$UsageInstanceProps"];
const leaf = "./virtual-ts-instance-props.js";

/** Derive the private predicate closure and the three public forwarding entries. */
export async function instancePropExports(root: string, pending: ReadonlyMap<string, string>) {
  const read = (file: string) => pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
  const canonical = read(
    "typechecker/typechecker/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  );
  const parsed = ts.createSourceFile("canonical.d.ts", canonical, ts.ScriptTarget.Latest, true);
  const declarations: ts.TypeAliasDeclaration[] = [];
  function visit(node: ts.Node) {
    if (ts.isTypeAliasDeclaration(node) && names.includes(node.name.text)) declarations.push(node);
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  assert.deepEqual(
    declarations.map((node) => node.name.text),
    names,
  );
  for (const node of declarations) {
    assert.deepEqual(
      node.typeParameters?.map((parameter) => parameter.name.text),
      ["C", "I"],
    );
    assert.ok(
      node.typeParameters?.every((parameter) => !parameter.constraint && !parameter.default),
    );
  }
  const body = [
    "// Generated from canonical instance-props predicates. Do not edit.",
    'import type { $ComponentRawProps, IsAny as $IsAny } from "./virtual-ts.js" with { "resolution-mode": "import" };',
    ...declarations.map((node) => node.getText(parsed).replace(/^export\s+/u, "")),
    // Explicit exports prevent the private predicate from becoming an implicit SDK export.
    "export type { $UsageInstanceProps };",
  ].join("\n");
  const generated = await format("virtual-ts-instance-props.d.ts", body, { printWidth: 100 });
  assert.deepEqual(generated.errors, []);
  const outputs = new Map([["cli/npm/vize/virtual-ts-instance-props.d.ts", generated.code]]);
  for (const extension of ["ts", "mts", "cts"]) {
    const file = `cli/npm/vize/virtual-ts.d.${extension}`;
    const original = read(file);
    const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
    const removed = source.statements.filter(
      (node) =>
        (ts.isTypeAliasDeclaration(node) && names.includes(node.name.text)) ||
        (ts.isImportDeclaration(node) &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === leaf),
    );
    let remaining = original;
    for (const node of [...removed].sort((left, right) => right.pos - left.pos))
      remaining = remaining.slice(0, node.getFullStart()) + remaining.slice(node.end);
    const remainingSource = ts.createSourceFile(file, remaining, ts.ScriptTarget.Latest, true);
    const anchors = remainingSource.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === "$UsageProps",
    );
    assert.equal(anchors.length, 1, "one public usage contract anchor");
    const forward = `\nimport type * as __inst from "${leaf}" with { "resolution-mode": "import" };\nexport type $UsageInstanceProps<C, I> = __inst.$UsageInstanceProps<C, I>;\n`;
    const offset = anchors[0]!.end;
    const result = await format(
      file,
      remaining.slice(0, offset) + forward + remaining.slice(offset),
      { printWidth: 100 },
    );
    assert.deepEqual(result.errors, []);
    outputs.set(file, result.code);
  }
  return outputs;
}
