import assert from "node:assert/strict";
import ts from "typescript";

export type HmrKind = "full-reload" | "template-only";
export interface HmrMetadata {
  kind: HmrKind;
  literalSpan: { start: number; end: number; quote: string };
  bridgeSpan: { start: number; end: number };
}

function field(node: ts.Expression, name: string): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "_sfc_main" &&
    node.name.text === name
  );
}
function metadataTarget(node: ts.Expression): boolean {
  return (
    field(node, "__hmrUpdateType") ||
    (ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "_sfc_main" &&
      ts.isStringLiteral(node.argumentExpression) &&
      node.argumentExpression.text === "__hmrUpdateType")
  );
}
function hot(node: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "hot" &&
    ts.isMetaProperty(node.expression) &&
    node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
    node.expression.name.text === "meta"
  );
}
function hotCall(statement: ts.Statement, method: string): boolean {
  return (
    ts.isExpressionStatement(statement) &&
    ts.isCallExpression(statement.expression) &&
    ts.isPropertyAccessExpression(statement.expression.expression) &&
    statement.expression.expression.name.text === method &&
    hot(statement.expression.expression.expression)
  );
}
function assignment(statement: ts.Statement, name: string): ts.BinaryExpression | undefined {
  if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression)) return;
  const expression = statement.expression;
  return expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && field(expression.left, name)
    ? expression
    : undefined;
}
function isFallback(node: ts.BinaryExpression): boolean {
  if (
    !ts.isStringLiteral(node.right) ||
    node.right.text !== "full-reload" ||
    !ts.isExpressionStatement(node.parent) ||
    !ts.isBlock(node.parent.parent)
  )
    return false;
  const block = node.parent.parent;
  const guard = block.parent;
  if (
    block.statements.length !== 1 ||
    !ts.isIfStatement(guard) ||
    guard.thenStatement !== block ||
    !ts.isBlock(guard.parent) ||
    !ts.isIfStatement(guard.parent.parent) ||
    !hot(guard.parent.parent.expression) ||
    guard.elseStatement ||
    guard.parent.parent.elseStatement ||
    guard.parent.parent.parent.kind !== ts.SyntaxKind.SourceFile
  )
    return false;
  const condition = guard.expression;
  if (
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken ||
    !ts.isPrefixUnaryExpression(condition.left) ||
    condition.left.operator !== ts.SyntaxKind.ExclamationToken ||
    !ts.isIdentifier(condition.left.operand) ||
    condition.left.operand.text !== "rerenderRequested"
  )
    return false;
  return (
    ts.isBinaryExpression(condition.right) &&
    condition.right.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    field(condition.right.left, "__hmrUpdateType") &&
    ts.isStringLiteral(condition.right.right) &&
    condition.right.right.text === "template-only"
  );
}

export function hmrMetadata(code: string): HmrMetadata | null {
  const source = ts.createSourceFile(
    "transformed-module.js",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const primary: ts.BinaryExpression[] = [];
  const secondary: ts.BinaryExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      metadataTarget(node.left)
    ) {
      assert.ok(
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          field(node.left, "__hmrUpdateType"),
        "unexpected HMR metadata assignment form",
      );
      if (
        ts.isExpressionStatement(node.parent) &&
        ts.isBlock(node.parent.parent) &&
        ts.isIfStatement(node.parent.parent.parent) &&
        node.parent.parent.parent.thenStatement === node.parent.parent &&
        hot(node.parent.parent.parent.expression) &&
        node.parent.parent.parent.parent === source
      )
        primary.push(node);
      else {
        assert.ok(isFallback(node), "HMR metadata assignment appears outside its generated bridge");
        secondary.push(node);
      }
    }
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      metadataTarget(node.operand)
    )
      assert.fail("unexpected HMR metadata unary update");
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(primary.length <= 1, "multiple primary HMR metadata assignments");
  assert.ok(secondary.length <= 1, "multiple HMR fallback metadata assignments");
  if (primary.length === 0) {
    assert.equal(secondary.length, 0, "fallback HMR metadata lacks its primary bridge");
    return null;
  }
  const node = primary[0];
  const statement = node.parent;
  assert.ok(ts.isExpressionStatement(statement) && ts.isBlock(statement.parent));
  const block = statement.parent;
  const bridge = block.parent;
  assert.ok(ts.isIfStatement(bridge) && !bridge.elseStatement);
  const id = assignment(block.statements[0], "__hmrId");
  assert.ok(
    id &&
      ts.isStringLiteral(id.right) &&
      block.statements[1] === statement &&
      block.statements.some((entry) => hotCall(entry, "accept")) &&
      block.statements.some((entry) => hotCall(entry, "on")),
    "HMR metadata must occupy the exact generated bridge slot",
  );
  assert.ok(
    ts.isStringLiteral(node.right) &&
      (node.right.text === "full-reload" || node.right.text === "template-only"),
    "unexpected effective HMR metadata kind",
  );
  const quote = code[node.right.getStart(source)];
  assert.ok(quote === "'" || quote === '"');
  assert.equal(
    code.slice(node.right.getStart(source) + 1, node.right.getEnd() - 1),
    node.right.text,
    "escaped HMR metadata is not the generated literal",
  );
  return {
    kind: node.right.text,
    literalSpan: { start: node.right.getStart(source) + 1, end: node.right.getEnd() - 1, quote },
    bridgeSpan: { start: bridge.getStart(source), end: bridge.getEnd() },
  };
}
