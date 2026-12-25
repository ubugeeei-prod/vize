import assert from "node:assert/strict";
import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";

type Edit = { start: number; end: number; previous: string };

/** Invert only the generated constructor callback witness for historical byte checks. */
export function beforeBoundCallbackProps(source: string): string {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const edits: Edit[] = [];
  function visit(node: ts.Node): void {
    if (ts.isTypeAliasDeclaration(node) && ts.isBlock(node.parent)) {
      const match = /^(__vize_props_bound_(\d+))_ctor$/u.exec(node.name.text);
      if (match) {
        const line = source.lastIndexOf("\n", node.getStart(parsed) - 1) + 1;
        const start = source.lastIndexOf("\n", line - 2) + 1;
        if (source.slice(start, line).trim() === "// @ts-ignore Inference-only gate.") {
          restore(node, match[1]!, match[2]!, start);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  function restore(node: ts.TypeAliasDeclaration, gate: string, idx: string, start: number): void {
    assert.ok(ts.isBlock(node.parent));
    assert.ok(ts.isConditionalTypeNode(node.type));
    assert.ok(ts.isTypeQueryNode(node.type.checkType));
    const component = node.type.checkType.exprName.getText(parsed);
    const indent = /^ */u.exec(source.slice(start))![0];
    const parameters = `globalThis.ConstructorParameters<${gate}_ctor>`;
    const declaration = `${indent}// @ts-ignore Inference-only gate.\n${indent}type ${gate}_ctor = typeof ${component} extends { readonly __vizeComponentMarker: true } ? any : typeof ${component}; type ${gate}_length = ${parameters}["length"]; type ${gate} = number extends ${gate}_length ? false : 0 extends ${gate}_length ? false : 1 extends ${gate}_length ? true : 2 extends ${gate}_length ? true : false; type ${gate}_input = ${gate} extends true ? ${parameters}[0] : never;\n`;
    assert.equal(source.slice(start, start + declaration.length), declaration);
    const variables = node.parent.statements.flatMap((statement) =>
      ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [],
    );
    const resolved = variables.filter(
      (declaration) =>
        ts.isIdentifier(declaration.name) &&
        new RegExp(`^__vize_resolved_.+_props_${idx}$`, "u").test(declaration.name.text),
    );
    assert.equal(resolved.length, 1);
    const resolvedName = resolved[0]!.name.getText(parsed);
    const selectedName = resolvedName.replace("__vize_resolved_", "__vize_selected_");
    const instance = `__vize_props_instance_${idx}`;
    const instanceDeclarations = variables.filter(
      (declaration) => declaration.name.getText(parsed) === instance,
    );
    assert.equal(instanceDeclarations.length, 1);
    const instanceLine =
      source.lastIndexOf("\n", instanceDeclarations[0]!.parent.parent.getStart(parsed) - 1) + 1;
    const instanceStart = source.lastIndexOf("\n", instanceLine - 2) + 1;
    const construction = `${indent}// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.\n${indent}const ${instance} = new (undefined as unknown as (${gate} extends true ? typeof ${component} : any))(undefined as unknown as typeof ${selectedName});\n${indent}// @ts-ignore An instance may lack the member.\n${indent}type ${gate}_props = ${gate} extends true ? 0 extends (1 & (typeof ${instance})["$props"]) ? typeof ${resolvedName} : (typeof ${instance})["$props"] : typeof ${resolvedName};\n`;
    assert.equal(source.slice(instanceStart, instanceStart + construction.length), construction);
    edits.push(
      { start, end: start + declaration.length, previous: "" },
      { start: instanceStart, end: instanceStart + construction.length, previous: "" },
    );
    let selectors = 0;
    function types(child: ts.Node): void {
      const name = ts.isImportTypeNode(child)
        ? child.qualifier?.getText(parsed)
        : ts.isTypeReferenceNode(child)
          ? child.typeName.getText(parsed)
          : undefined;
      const args =
        ts.isImportTypeNode(child) || ts.isTypeReferenceNode(child)
          ? child.typeArguments
          : undefined;
      if (
        name === "$PropsSelector" &&
        args?.[0]?.getText(parsed) ===
          `${gate} extends true ? ${gate}_input : typeof ${resolvedName}`
      ) {
        assert.equal(args.length, 1);
        selectors += 1;
        edits.push({
          start: args[0].getStart(parsed),
          end: args[0].end,
          previous: `typeof ${resolvedName}`,
        });
      }
      if (name === "$ResolvedProp" && args?.[0]?.getText(parsed) === `${gate}_props`) {
        assert.equal(args.length, 4);
        assert.equal(args[1]!.getText(parsed), `typeof ${selectedName}`);
        edits.push({
          start: args[0].getStart(parsed),
          end: args[0].end,
          previous: `typeof ${resolvedName}`,
        });
      }
      ts.forEachChild(child, types);
    }
    types(node.parent);
    assert.equal(selectors, 1);
  }
  visit(parsed);
  let previous = source;
  let boundary = source.length;
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    assert.ok(edit.end <= boundary, "constructor witness edits cannot overlap");
    previous = previous.slice(0, edit.start) + edit.previous + previous.slice(edit.end);
    boundary = edit.start;
  }
  return previous;
}
