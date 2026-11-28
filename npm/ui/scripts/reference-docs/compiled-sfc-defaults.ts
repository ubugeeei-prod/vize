/** Read implicit prop defaults from Vue's actual emitted constructors and supplied type graph. */
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";

import { compileScript, invalidateTypeCache, type SFCDescriptor } from "@vue/compiler-sfc";
import ts from "typescript";

import type { ComponentPropContractSource } from "./component-defaults.ts";
import { memberName } from "./ts-scope.ts";

/** Compile without evaluating application code or reading an unprovided type dependency. */
export function compiledStandalonePropDefaults(
  descriptor: SFCDescriptor,
  sources: readonly ComponentPropContractSource[],
  members: ReadonlyMap<string, ts.PropertySignature>,
): ReadonlyMap<string, string> {
  const files = new Map(sources.map(({ filename, text }) => [resolve(filename), text]));
  assert.equal(files.size, sources.length, "Duplicate SFC type source");
  for (const text of [descriptor.source, ...files.values()])
    assert.ok(!text.includes("@vue-ignore"), "Ignored Vue type evidence is unsupported");
  const parsed = new Map(
    [...files].map(([filename, text]) => [
      filename,
      ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true),
    ]),
  );
  const inspect = (node: ts.Node): void => {
    assert.ok(
      !ts.isImportTypeNode(node) &&
        !ts.isImportEqualsDeclaration(node) &&
        !ts.isModuleDeclaration(node) &&
        !(ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword),
      "Indirect or namespace SFC type sources are unsupported",
    );
    ts.forEachChild(node, inspect);
  };
  for (const [filename, source] of parsed) {
    inspect(source);
    for (const statement of source.statements) {
      assert.ok(!ts.isExportDeclaration(statement), "Reexported SFC type evidence is unsupported");
      if (!ts.isImportDeclaration(statement)) continue;
      const bindings = statement.importClause?.namedBindings;
      assert.ok(
        ts.isStringLiteral(statement.moduleSpecifier) &&
          /^(?:\.\/|\.\.\/).*\.(?:js|ts)$/u.test(statement.moduleSpecifier.text) &&
          statement.importClause?.isTypeOnly &&
          !statement.importClause.name &&
          bindings &&
          ts.isNamedImports(bindings),
        "Expected an exact named relative SFC type import",
      );
      const dependency = resolve(
        dirname(filename),
        statement.moduleSpecifier.text.replace(/\.js$/u, ".ts"),
      );
      const target = parsed.get(dependency);
      assert.ok(target, `Missing supplied SFC type dependency: ${dependency}`);
      for (const binding of bindings.elements) {
        assert.ok(!binding.propertyName, "Aliased SFC type evidence is unsupported");
        const declarations = target.statements.filter(
          (declaration) =>
            (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) &&
            declaration.name.text === binding.name.text,
        );
        const declaration = declarations[0];
        assert.ok(
          declarations.length === 1 &&
            declaration &&
            (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) &&
            declaration.modifiers?.some(
              (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
            ) &&
            !declaration.modifiers.some(
              (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
            ),
          `Expected one exported SFC dependency type: ${binding.name.text}`,
        );
      }
    }
  }
  // Vue caches imported type scopes by path; mutation controls must read the supplied bytes.
  for (const filename of files.keys()) invalidateTypeCache(filename);
  const compiled = compileScript(descriptor, {
    id: "documentation-standalone-props",
    fs: {
      fileExists: (filename) => files.has(resolve(filename)),
      readFile(filename) {
        const text = files.get(resolve(filename));
        assert.ok(text !== undefined, `Unprovided SFC type source: ${filename}`);
        return text;
      },
    },
  });
  assert.deepEqual(
    [...(compiled.deps ?? [])].map((filename) => resolve(filename)).sort(),
    [...files.keys()].sort(),
    "Every supplied SFC type source must be an actual compiler dependency",
  );
  const emitted = ts.createSourceFile(
    descriptor.filename,
    compiled.content,
    ts.ScriptTarget.Latest,
    true,
  );
  const exports = emitted.statements.filter(ts.isExportAssignment);
  const expression = exports[0]?.expression;
  assert.ok(
    exports.length === 1 &&
      expression &&
      ts.isCallExpression(expression) &&
      expression.arguments.length === 1 &&
      ts.isObjectLiteralExpression(expression.arguments[0]!),
    "Expected a compiled Vue component object",
  );
  const declarations = expression.arguments[0].properties.filter(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) && memberName(property.name) === "props",
  );
  const props = declarations[0]?.initializer;
  assert.ok(
    declarations.length === 1 && props && ts.isObjectLiteralExpression(props),
    "Expected one compiled Vue prop object",
  );
  const result = new Map<string, string>();
  for (const prop of props.properties) {
    assert.ok(
      ts.isPropertyAssignment(prop) &&
        !ts.isComputedPropertyName(prop.name) &&
        ts.isObjectLiteralExpression(prop.initializer),
      "Expected a compiled named prop declaration",
    );
    const name = memberName(prop.name);
    const member = members.get(name);
    assert.ok(member && !result.has(name), `Unexpected compiled SFC prop: ${name}`);
    const fields = new Map(
      prop.initializer.properties.map((field) => {
        assert.ok(
          ts.isPropertyAssignment(field) && !ts.isComputedPropertyName(field.name),
          `Unsupported compiled prop field: ${name}`,
        );
        return [memberName(field.name), field.initializer] as const;
      }),
    );
    assert.deepEqual([...fields.keys()].sort(), ["required", "type"], name);
    assert.equal(fields.size, prop.initializer.properties.length, name);
    assert.equal(
      fields.get("required")?.kind,
      member.questionToken ? ts.SyntaxKind.FalseKeyword : ts.SyntaxKind.TrueKeyword,
      `${name}: compiled optionality must match the public interface`,
    );
    const type = fields.get("type");
    assert.ok(type);
    assert.ok(
      type.kind === ts.SyntaxKind.NullKeyword ||
        (ts.isIdentifier(type) &&
          ["Boolean", "String", "Number", "Object", "Array", "Function"].includes(type.text)),
      `${name}: unsupported emitted Vue prop constructor`,
    );
    result.set(name, ts.isIdentifier(type) && type.text === "Boolean" ? "false" : "undefined");
  }
  assert.deepEqual([...result.keys()].sort(), [...members.keys()].sort(), "Complete emitted props");
  return result;
}
