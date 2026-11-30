import assert from "node:assert/strict";
import ts from "../../npm/cli/node_modules/typescript/lib/typescript.js";
import { beforeBoundCallbackProps } from "./bound-props-output-transition.ts";

/** Restore only the shared root-instance expression for historical byte oracles. */
export function beforeSharedInstanceProps(source: string): string {
  source = beforeBoundCallbackProps(source);
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; previous: string }[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isImportTypeNode(node) &&
      node.qualifier?.getText(parsed) === "$UsageInstanceProps" &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal) &&
      ["vize:virtual-ts", "vize/virtual-ts"].includes(node.argument.literal.text)
    ) {
      assert.ok(ts.isTypeAliasDeclaration(node.parent));
      assert.match(node.parent.name.text, /^__.+_Props_\d+$/u);
      assert.equal(node.typeArguments?.length, 2);
      const [component, selected] = node.typeArguments!;
      assert.ok(component && ts.isTypeQueryNode(component));
      assert.ok(selected && ts.isParenthesizedTypeNode(selected));
      const selection = selected.getText(parsed);
      const pair =
        /^\(typeof (\w+)\.withArguments extends \{ \$props: unknown \} \? typeof \1\.withArguments : typeof \1\.withoutArguments\)$/u.exec(
          selection,
        );
      assert.ok(pair, "preserve the exact captured constructor selection");
      const componentType = component.getText(parsed);
      const module = JSON.stringify(node.argument.literal.text);
      const raw = `import(${module}).$ComponentRawProps<${componentType}>`;
      const record = "Record<string, unknown>";
      const props = `${componentType} extends { readonly __vizeComponentMarker: true } ? ${raw} : 0 extends (1 & ${selection}) ? ${raw} : ${selection} extends { $props: infer __P } ? unknown extends __P ? ${record} : __P : ${raw}`;
      const previous = `${componentType} extends { __vizeCheck: infer __F } ? (import(${module}).IsAny<__F> extends true ? ${props} : ${record}) : ${props}`;
      edits.push({ start: node.getStart(parsed), end: node.end, previous });
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  let previous = source;
  for (const edit of edits.reverse())
    previous = previous.slice(0, edit.start) + edit.previous + previous.slice(edit.end);
  return previous;
}
