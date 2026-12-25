import assert from "node:assert/strict";
import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";

type Edit = { start: number; end: number; previous: string };

const gateComment = "// @ts-ignore Inference-only gate.";
const instanceComment =
  "// @ts-ignore Inference-only bound instance; the mapped whole-props call owns diagnostics.";
const checkerComment = "// @ts-ignore An instance may lack the member.";

/**
 * Invert only the bound whole-props checker of native constructor usages for
 * historical byte checks: its gate, inert instance and checker alias, and the
 * checker the whole-props call reads in place of the usage's own.
 */
export function beforeBoundPropsChecker(source: string): string {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const edits: Edit[] = [];
  const lineStart = (position: number) => source.lastIndexOf("\n", position - 1) + 1;
  const lineEnd = (position: number) => source.indexOf("\n", position) + 1;
  function visit(node: ts.Node): void {
    if (ts.isTypeAliasDeclaration(node) && ts.isBlock(node.parent)) {
      const match = /^(__vize_check_bound_\d+)_ctor$/u.exec(node.name.text);
      if (match) restore(node, node.parent, match[1]!);
    }
    ts.forEachChild(node, visit);
  }
  function restore(node: ts.TypeAliasDeclaration, block: ts.Block, gate: string): void {
    assert.ok(ts.isConditionalTypeNode(node.type));
    assert.ok(ts.isTypeQueryNode(node.type.checkType));
    const component = node.type.checkType.exprName.getText(parsed);
    const line = lineStart(node.getStart(parsed));
    const start = lineStart(line - 1);
    const indent = /^ */u.exec(source.slice(line))![0];
    assert.equal(source.slice(start, line), `${indent}${gateComment}\n`);
    const parameters = `globalThis.ConstructorParameters<${gate}_ctor>`;
    const declaration = `${indent}type ${gate}_ctor = typeof ${component} extends { readonly __vizeComponentMarker: true } ? any : typeof ${component}; type ${gate}_length = ${parameters}["length"]; type ${gate} = number extends ${gate}_length ? false : 0 extends ${gate}_length ? false : 1 extends ${gate}_length ? true : 2 extends ${gate}_length ? true : false; type ${gate}_input = ${gate} extends true ? ${parameters}[0] : never;\n`;
    assert.equal(source.slice(line, line + declaration.length), declaration);

    const statements = block.statements;
    const index = statements.indexOf(node);
    const instance = statements[index + 4];
    assert.ok(instance && ts.isVariableStatement(instance));
    const [binding] = instance.declarationList.declarations;
    assert.equal(instance.declarationList.declarations.length, 1);
    assert.equal(binding!.name.getText(parsed), `${gate}_instance`);
    const instanceLine = lineStart(instance.getStart(parsed));
    assert.equal(
      instanceLine,
      line + declaration.length + indent.length + instanceComment.length + 1,
    );
    assert.equal(
      source.slice(line + declaration.length, instanceLine),
      `${indent}${instanceComment}\n`,
    );
    assert.ok(
      instance
        .getText(parsed)
        .startsWith(
          `const ${gate}_instance = new (undefined as unknown as (${gate} extends true ? typeof ${component} : any))(`,
        ),
    );

    const checker = statements[index + 5];
    assert.ok(checker && ts.isTypeAliasDeclaration(checker));
    assert.ok(ts.isConditionalTypeNode(checker.type));
    const original = checker.type.falseType.getText(parsed);
    assert.match(original, /^__\w+_Check_\d+$/u);
    assert.equal(checker.name.text, `${original}_bound`);
    const checkerLine = lineStart(checker.getStart(parsed));
    assert.equal(source.slice(lineEnd(instance.end), checkerLine), `${indent}${checkerComment}\n`);
    const end = lineEnd(checker.end);
    assert.equal(end, checker.end + 1);
    edits.push({ start, end, previous: "" });

    let references = 0;
    function callee(child: ts.Node): void {
      if (ts.isTypeReferenceNode(child) && child.typeName.getText(parsed) === `${original}_bound`) {
        references += 1;
        edits.push({ start: child.getStart(parsed), end: child.end, previous: original });
      }
      ts.forEachChild(child, callee);
    }
    callee(statements[index + 6]!);
    assert.equal(references, 1);
  }
  visit(parsed);
  let previous = source;
  let boundary = source.length;
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    assert.ok(edit.end <= boundary, "bound checker edits cannot overlap");
    previous = previous.slice(0, edit.start) + edit.previous + previous.slice(edit.end);
    boundary = edit.start;
  }
  return previous;
}
