/** Preserve source-owned prop members through one complete local interface base. */
import assert from "node:assert/strict";

import ts from "typescript";

import { memberName } from "./ts-scope.ts";

/** Refuse merged, imported, generic, chained, cyclic, or overridden base contracts. */
export function componentPropInterface(source: ts.SourceFile, name: string) {
  const declaration = (name: string): ts.InterfaceDeclaration => {
    const declarations = source.statements.filter(
      (statement) =>
        (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === name,
    );
    const contract = declarations[0];
    assert.ok(
      declarations.length === 1 &&
        contract &&
        ts.isInterfaceDeclaration(contract) &&
        contract.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
        !contract.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
      `Expected complete exported SFC prop interface: ${name}`,
    );
    return contract;
  };
  const contract = declaration(name);
  const inherited: ts.TypeElement[] = [];
  if (contract.heritageClauses?.length) {
    const clause = contract.heritageClauses[0];
    const type = clause?.types[0];
    assert.ok(
      !contract.typeParameters?.length &&
        contract.heritageClauses.length === 1 &&
        clause?.token === ts.SyntaxKind.ExtendsKeyword &&
        clause.types.length === 1 &&
        type &&
        ts.isIdentifier(type.expression) &&
        !type.typeArguments?.length &&
        type.expression.text !== name,
      `Expected one nongeneric local prop base: ${name}`,
    );
    const base = declaration(type.expression.text);
    assert.ok(
      !base.heritageClauses?.length && !base.typeParameters?.length,
      `Expected a complete unchained local prop base: ${name}`,
    );
    inherited.push(...base.members);
  }
  const names = new Set<string>();
  const members = [...inherited, ...contract.members].map((member) => {
    assert.ok(
      ts.isPropertySignature(member) && !ts.isComputedPropertyName(member.name) && member.type,
      `Expected named typed prop member: ${name}`,
    );
    const prop = memberName(member.name);
    assert.ok(!names.has(prop), `Duplicate or overridden prop member: ${name}.${prop}`);
    names.add(prop);
    return member;
  });
  return { contract, members };
}
