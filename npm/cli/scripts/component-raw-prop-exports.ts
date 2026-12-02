import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { format } from "oxfmt";
import ts from "typescript";

const names = [
  "$PublicProps",
  "$GeneratedStaticRawProps",
  "$PickInstanceProps",
  "$IntersectedConstructorProps",
  "$OwnPropKeys",
  "$WrapperAddedProps",
  "$ComponentRawProps",
];
const leaf = "./virtual-ts-raw-props.js";
const genericFunctionAlias = "$IsLibraryGenericExport";
const previousGenericFunction =
  "type $IsLibraryGenericExport<C> = C extends { __vizeCheck: any } | { readonly __vizeComponentMarker: true } ? false : C extends (...args: any[]) => infer __R ? 0 extends (1 & __R) ? false : '__ctx' extends keyof __R ? true : false : false;";

/** Keep installed component props identical to the batch helper's policy. */
export async function componentRawPropExports(root: string, pending: ReadonlyMap<string, string>) {
  const read = (file: string) => pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
  const canonical = read(
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  );
  const parsed = ts.createSourceFile("canonical.d.ts", canonical, ts.ScriptTarget.Latest, true);
  const declarations = new Map<string, ts.TypeAliasDeclaration>();
  function visit(node: ts.Node) {
    if (ts.isTypeAliasDeclaration(node)) {
      assert.ok(!declarations.has(node.name.text), "unique canonical alias");
      declarations.set(node.name.text, node);
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  const genericFunction = declarations.get(genericFunctionAlias);
  assert.ok(genericFunction, "the canonical functional-component classifier exists");
  const previousClassifier = ts.createSourceFile(
    "previous.d.ts",
    previousGenericFunction,
    ts.ScriptTarget.Latest,
    true,
  );
  const previousAlias = previousClassifier.statements[0];
  assert.ok(previousAlias && ts.isTypeAliasDeclaration(previousAlias));
  const classifierBody = async (node: ts.TypeAliasDeclaration, source: ts.SourceFile) => {
    const formatted = await format(
      "classifier.d.ts",
      `type Classifier<C> = ${node.type.getText(source)};`,
      { printWidth: 100 },
    );
    assert.deepEqual(formatted.errors, [], "the classifier must parse");
    return formatted.code;
  };
  const previousBody = await classifierBody(previousAlias, previousClassifier);
  const canonicalBody = await classifierBody(genericFunction, parsed);
  const body = [
    "// Generated from canonical component raw-prop helpers. Do not edit.",
    'import type { $IsAny } from "./generated/content-mapper-types.js" with { "resolution-mode": "import" };',
    ...names.map((name) => {
      const node = declarations.get(name);
      assert.ok(node, `canonical ${name}`);
      return node.getText(parsed).replace(/^export\s+/u, "");
    }),
    "export type { $ComponentRawProps };",
  ].join("\n");
  const generated = await format("virtual-ts-raw-props.d.ts", body, { printWidth: 100 });
  assert.deepEqual(generated.errors, []);
  const outputs = new Map([["npm/cli/virtual-ts-raw-props.d.ts", generated.code]]);
  for (const extension of ["ts", "mts", "cts"]) {
    const file = `npm/cli/virtual-ts.d.${extension}`;
    let original = read(file);
    const publicSource = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
    const publicClassifiers = publicSource.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === genericFunctionAlias,
    );
    assert.equal(publicClassifiers.length, 1, "one published functional-component classifier");
    const publicClassifier = publicClassifiers[0]!;
    const currentBody = await classifierBody(publicClassifier, publicSource);
    assert.ok(
      currentBody === previousBody || currentBody === canonicalBody,
      `${file} has an unknown classifier; refuse to overwrite drift`,
    );
    original =
      original.slice(0, publicClassifier.getStart(publicSource)) +
      genericFunction.getText(parsed) +
      original.slice(publicClassifier.end);
    // Preserve the entry point's existing implicit SDK exports.
    for (const name of ["$HasInstanceRawProps", "$HasStaticRawProps"]) {
      const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
      const matches = source.statements.filter(
        (node): node is ts.TypeAliasDeclaration =>
          ts.isTypeAliasDeclaration(node) && node.name.text === name,
      );
      assert.equal(matches.length, 1);
      const node = matches[0]!;
      original =
        original.slice(0, node.getStart(source)) +
        declarations.get(name)!.getText(parsed) +
        original.slice(node.end);
    }
    const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
    const removed = source.statements.filter(
      (node) =>
        (ts.isTypeAliasDeclaration(node) && names.slice(1).includes(node.name.text)) ||
        (ts.isImportDeclaration(node) &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === leaf),
    );
    assert.equal(
      removed.filter(
        (node) => ts.isTypeAliasDeclaration(node) && node.name.text === "$ComponentRawProps",
      ).length,
      1,
    );
    let remaining = original;
    for (const node of [...removed].reverse())
      remaining = remaining.slice(0, node.getFullStart()) + remaining.slice(node.end);
    const remainingSource = ts.createSourceFile(file, remaining, ts.ScriptTarget.Latest, true);
    const anchors = remainingSource.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === "$HasRawProps",
    );
    assert.equal(anchors.length, 1, "one raw-props policy anchor");
    const offset = anchors[0]!.getFullStart();
    const forward = `\nimport type * as __raw from "${leaf}" with { "resolution-mode": "import" };\nexport type $ComponentRawProps<C, __P = __raw.$ComponentRawProps<C>> = unknown extends __P ? Record<string, unknown> : __P;\n`;
    const result = await format(
      file,
      remaining.slice(0, offset) + forward + remaining.slice(offset),
      {
        printWidth: 100,
      },
    );
    assert.deepEqual(result.errors, []);
    outputs.set(file, result.code);
  }
  return outputs;
}
