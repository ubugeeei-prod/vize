/** Keep packaged component contracts on the same approved policies as Canon. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { format } from "oxfmt";

const previous = {
  $IsLibraryGenericExport:
    "export type $IsLibraryGenericExport<C> = C extends { __vizeCheck: any } | { readonly __vizeComponentMarker: true } ? false : C extends (...args: any[]) => infer __R ? 0 extends (1 & __R) ? false : '__ctx' extends keyof __R ? true : false : false;",
  $FallthroughSpreadGuard:
    "type $FallthroughSpreadGuard<C, P, A, __K = $InvalidFallthroughSpreadKeys<P, $FallthroughProps<C>, A>> = string extends keyof P ? unknown : [__K] extends [never] ? unknown : { readonly __vizeInvalidFallthroughSpreadValues: __K };",
  $NativeNavigationSlots:
    "type $NativeNavigationSlots<C> = C extends new (...args: any[]) => { $slots: any } ? $IsAny<InstanceType<C>> extends true ? $EmptyVueNavigationSlots<C> : $IsAny<InstanceType<C>['$slots']> extends true ? any : unknown extends InstanceType<C>['$slots'] ? any : InstanceType<C>['$slots'] : any;",
} as const;
const names = Object.keys(previous) as (keyof typeof previous)[];
const printer = ts.createPrinter({ removeComments: true });
function alias(text: string, name: string, label: string) {
  const source = ts.createSourceFile(label, text, ts.ScriptTarget.Latest, true);
  const found: ts.TypeAliasDeclaration[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === name) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(found.length, 1, `${label}: exactly one ${name}`);
  return { source, node: found[0]! };
}
function identity(text: string, name: string, label: string): string {
  const { source, node } = alias(text, name, label);
  const transformed = ts.transform(node, [
    (context) => {
      const visit: ts.Visitor = (child) =>
        ts.isStringLiteral(child)
          ? context.factory.createStringLiteral(child.text)
          : ts.isParenthesizedTypeNode(child)
            ? ts.visitNode(child.type, visit)
            : ts.visitEachChild(child, visit, context);
      return (child) => ts.visitNode(child, visit) as ts.TypeAliasDeclaration;
    },
  ]);
  try {
    return printer.printNode(ts.EmitHint.Unspecified, transformed.transformed[0]!, source);
  } finally {
    transformed.dispose();
  }
}
export async function componentContractExports(root: string, pending: ReadonlyMap<string, string>) {
  const canonical = readFileSync(
    path.join(
      root,
      "typechecker/typechecker/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    ),
    "utf8",
  );
  const emitter = readFileSync(
    path.join(root, "typechecker/typechecker/src/virtual_ts/scope/component_slots.rs"),
    "utf8",
  );
  const nav = /("  type \$NativeNavigationSlots[^\n]+"),/u.exec(emitter);
  assert.ok(nav, "one source-owned native navigation slot declaration");
  const navigation = JSON.parse(nav[1]!) as string;
  const output = new Map<string, string>();
  for (const extension of ["ts", "mts", "cts"]) {
    const file = `cli/npm/vize/virtual-ts.d.${extension}`;
    let text = pending.get(file) ?? readFileSync(path.join(root, file), "utf8");
    for (const name of names) {
      const target = name === "$NativeNavigationSlots" ? navigation : canonical;
      const { source, node } = alias(target, name, "canonical component contract");
      const desired = printer.printNode(ts.EmitHint.Unspecified, node, source);
      const current = alias(text, name, file);
      const actual = identity(text, name, file);
      assert.ok(
        actual === identity(previous[name], name, "approved predecessor") ||
          actual === identity(desired, name, "current canonical"),
        `${file}: unknown ${name} policy`,
      );
      // Keep the emitter-owned navigation declaration verbatim, as with the
      // adjacent generated NavigationSlots policy. Other SDK aliases retain
      // their normal formatting and the existing source length limit.
      const ignore = "// prettier-ignore\n";
      const verbatim = name === "$NativeNavigationSlots";
      const rendered = await format(file, verbatim ? ignore + node.getText(source) : desired, {
        printWidth: 100,
      });
      assert.deepEqual(rendered.errors, [], `${file}: valid ${name}`);
      let prefix = text.slice(0, current.node.getStart(current.source));
      if (verbatim && prefix.endsWith(ignore)) prefix = prefix.slice(0, -ignore.length);
      text = prefix + rendered.code.trimEnd() + text.slice(current.node.end);
    }
    output.set(file, text);
  }
  return output;
}
