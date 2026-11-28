/** Bind source-checked script-setup defaults to their exact imported public interface. */
import { dirname, resolve } from "node:path";

import { parse } from "@vue/compiler-sfc";
import ts from "typescript";

import {
  requireGlobalPropBuiltins,
  type ComponentPropContractSource,
  type ComponentPropDefault,
} from "./component-defaults.ts";
import { commentText, memberName } from "./ts-scope.ts";
import { compiledImplicitPropDefaults } from "./compiled-sfc-defaults.ts";
import { componentPropInterface } from "./component-prop-interface.ts";

function literal(expression: ts.Expression, member: ts.PropertySignature): string {
  if (ts.isStringLiteralLike(expression)) return JSON.stringify(expression.text);
  if (ts.isNumericLiteral(expression)) return String(Number(expression.text));
  if (expression.kind === ts.SyntaxKind.TrueKeyword) return "true";
  if (expression.kind === ts.SyntaxKind.FalseKeyword) return "false";
  if (expression.kind === ts.SyntaxKind.NullKeyword) return "null";
  // A global undefined can be shadowed; require the unambiguous void form.
  if (
    ts.isVoidExpression(expression) &&
    ts.isNumericLiteral(expression.expression) &&
    expression.expression.text === "0"
  )
    return "undefined";
  if (ts.isArrowFunction(expression)) {
    const parameter = expression.parameters[0];
    const declared = member.type;
    const body = expression.body;
    if (
      expression.parameters.length === 1 &&
      !expression.modifiers?.length &&
      !expression.typeParameters?.length &&
      !expression.type &&
      parameter &&
      ts.isIdentifier(parameter.name) &&
      parameter.name.text !== "String" &&
      !parameter.dotDotDotToken &&
      !parameter.questionToken &&
      !parameter.initializer &&
      !parameter.modifiers?.length &&
      parameter.type?.kind === ts.SyntaxKind.NumberKeyword &&
      declared &&
      ts.isFunctionTypeNode(declared) &&
      !declared.typeParameters?.length &&
      declared.parameters.length === 1 &&
      !declared.parameters[0]?.dotDotDotToken &&
      !declared.parameters[0]?.questionToken &&
      !declared.parameters[0]?.initializer &&
      declared.parameters[0]?.type?.kind === ts.SyntaxKind.NumberKeyword &&
      declared.type.kind === ts.SyntaxKind.StringKeyword &&
      ts.isCallExpression(body) &&
      ts.isIdentifier(body.expression) &&
      body.expression.text === "String" &&
      !body.typeArguments?.length &&
      body.arguments.length === 1 &&
      ts.isIdentifier(body.arguments[0]!) &&
      body.arguments[0].text === parameter.name.text
    )
      return "(value) => String(value)";
  }
  throw new Error(`Unsupported SFC prop default: ${expression.getText()}`);
}

function booleanType(
  type: ts.TypeNode,
  source: ts.SourceFile,
  visited = new Set<string>(),
): boolean {
  if (type.kind === ts.SyntaxKind.BooleanKeyword) return true;
  if (ts.isParenthesizedTypeNode(type)) return booleanType(type.type, source, visited);
  if (ts.isUnionTypeNode(type))
    return type.types.map((member) => booleanType(member, source, new Set(visited))).includes(true);
  if (ts.isLiteralTypeNode(type))
    return [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(type.literal.kind);
  if (ts.isTypeReferenceNode(type)) {
    const name = type.typeName.getText(source);
    const aliases = source.statements.filter(
      (statement): statement is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(statement) && statement.name.text === name,
    );
    if (type.typeArguments?.length || aliases.length !== 1 || visited.has(name))
      throw new Error(`Unsupported SFC prop type: ${type.getText(source)}`);
    visited.add(name);
    return booleanType(aliases[0]!.type, source, visited);
  }
  if (
    [
      ts.SyntaxKind.StringKeyword,
      ts.SyntaxKind.NumberKeyword,
      ts.SyntaxKind.UndefinedKeyword,
      ts.SyntaxKind.NullKeyword,
    ].includes(type.kind) ||
    ts.isArrayTypeNode(type)
  )
    return false;
  throw new Error(`Unsupported SFC prop type: ${type.getText(source)}`);
}

/**
 * Audit exact imported interfaces with literal destructures, const objects, or compiled standalone props.
 *
 * Mixed scripts, generic/merged interfaces, unsupported bases, rest/computed bindings,
 * macro shadows, factories, and indirect defaults require their own contract.
 * The closed number-to-String callback is checked separately from Vue factories.
 * No application code is evaluated.
 */
export function sfcComponentPropDefaults(
  filename: string,
  text: string,
  interfaceName: string,
  contractSource: ComponentPropContractSource,
  typeSources: readonly ComponentPropContractSource[] = [],
): readonly ComponentPropDefault[] {
  const { descriptor, errors } = parse(text, { filename });
  const setup = descriptor.scriptSetup;
  if (
    errors.length ||
    descriptor.script ||
    !setup ||
    setup.lang !== "ts" ||
    "generic" in setup.attrs ||
    setup.src
  )
    throw new Error("Expected one nongeneric TypeScript setup block");
  const source = ts.createSourceFile(filename, setup.content, ts.ScriptTarget.Latest, true);
  requireGlobalPropBuiltins(source);
  const contracts = ts.createSourceFile(
    contractSource.filename,
    contractSource.text,
    ts.ScriptTarget.Latest,
    true,
  );
  let macroCalls = 0;
  const inspect = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "defineProps"
    )
      macroCalls++;
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isBindingElement(node) ||
        ts.isImportSpecifier(node) ||
        ts.isImportClause(node) ||
        ts.isNamespaceImport(node) ||
        ts.isImportEqualsDeclaration(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isEnumDeclaration(node) ||
        ts.isModuleDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === "defineProps"
    )
      throw new Error("Shadowed defineProps macro");
    ts.forEachChild(node, inspect);
  };
  inspect(source);
  if (macroCalls !== 1) throw new Error("Expected one defineProps macro");
  const imports = source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      return [];
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) return [];
    const specifier = statement.moduleSpecifier.text;
    return bindings.elements
      .filter((binding) => binding.name.text === interfaceName)
      .map((binding) => ({ name: binding.propertyName?.text ?? binding.name.text, specifier }));
  });
  const imported = imports[0];
  if (
    imports.length !== 1 ||
    !imported ||
    imported.name !== interfaceName ||
    !/^(?:\.\/|\.\.\/).*\.(?:js|ts)$/u.test(imported.specifier) ||
    resolve(dirname(filename), imported.specifier.replace(/\.js$/u, ".ts")) !==
      resolve(contractSource.filename)
  )
    throw new Error(`Expected exact imported SFC prop interface: ${interfaceName}`);
  if (
    source.statements.some(
      (statement) =>
        (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
        statement.name.text === interfaceName,
    )
  )
    throw new Error(`Shadowed SFC prop interface: ${interfaceName}`);
  const propContract = componentPropInterface(contracts, interfaceName);
  if (propContract.contract.typeParameters?.length)
    throw new Error(`Expected complete exported SFC prop interface: ${interfaceName}`);
  const declarationsWithMacro = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .filter(
      (declaration) =>
        declaration.initializer &&
        ts.isCallExpression(declaration.initializer) &&
        ts.isIdentifier(declaration.initializer.expression) &&
        declaration.initializer.expression.text === "defineProps",
    );
  const declaration = declarationsWithMacro[0];
  const standaloneCalls = source.statements
    .filter(ts.isExpressionStatement)
    .map((statement) => statement.expression)
    .filter(
      (expression) =>
        ts.isCallExpression(expression) &&
        ts.isIdentifier(expression.expression) &&
        expression.expression.text === "defineProps",
    );
  const standalone = standaloneCalls.length === 1;
  const call = standaloneCalls[0] ?? declaration?.initializer;
  if (
    declarationsWithMacro.length + standaloneCalls.length !== 1 ||
    (!standalone &&
      (!declaration ||
        (!ts.isObjectBindingPattern(declaration.name) && !ts.isIdentifier(declaration.name)))) ||
    !call ||
    !ts.isCallExpression(call) ||
    call.arguments.length !== 0 ||
    call.typeArguments?.length !== 1 ||
    !ts.isTypeReferenceNode(call.typeArguments[0]!) ||
    call.typeArguments[0]!.getText(source) !== interfaceName
  )
    throw new Error("Expected a direct typed prop binding");
  const bound = standalone || (declaration && ts.isIdentifier(declaration.name));
  if (!standalone && bound && declaration && !(declaration.parent.flags & ts.NodeFlags.Const))
    throw new Error("Expected a constant prop object binding");
  const defaults = new Map<string, ts.Expression | undefined>();
  for (const binding of declaration && ts.isObjectBindingPattern(declaration.name)
    ? declaration.name.elements
    : []) {
    if (
      binding.dotDotDotToken ||
      !ts.isIdentifier(binding.name) ||
      (binding.propertyName && ts.isComputedPropertyName(binding.propertyName))
    )
      throw new Error("Expected named prop destructure bindings");
    const name = binding.propertyName ? memberName(binding.propertyName) : binding.name.text;
    if (defaults.has(name)) throw new Error(`Duplicate SFC prop binding: ${name}`);
    defaults.set(name, binding.initializer);
  }
  const members = new Map<string, ts.PropertySignature>();
  for (const member of propContract.members) {
    if (!ts.isPropertySignature(member) || ts.isComputedPropertyName(member.name) || !member.type)
      throw new Error(`Expected named typed SFC props: ${interfaceName}`);
    const name = memberName(member.name);
    if (members.has(name)) throw new Error(`Duplicate SFC prop: ${name}`);
    if (bound) defaults.set(name, undefined);
    if (!defaults.has(name)) throw new Error(`Missing SFC prop binding: ${name}`);
    members.set(name, member);
  }
  for (const name of defaults.keys())
    if (!members.has(name)) throw new Error(`Undocumented SFC prop binding: ${name}`);
  if (!bound && typeSources.length)
    throw new Error("Additional type sources require an implicit compiled prop contract");
  const compiled = bound
    ? compiledImplicitPropDefaults(descriptor, [contractSource, ...typeSources], members)
    : undefined;
  return [...members].flatMap(([name, member]) => {
    if (!member.questionToken) return [];
    const tags = ts
      .getJSDocTags(member)
      .filter((tag) => ["default", "defaultValue"].includes(tag.tagName.text));
    if (tags.length > 1) throw new Error(`Duplicate SFC prop default: ${name}`);
    const value = defaults.get(name);
    return [
      {
        name,
        documented: tags[0] ? commentText(tags[0].comment).trim() : null,
        runtime:
          compiled?.get(name) ??
          (value
            ? literal(value, member)
            : booleanType(member.type!, contracts)
              ? "false"
              : "undefined"),
      },
    ];
  });
}
