/** Offline inverses only. No rewritten projection is ever executed or timed. */
import assert from "node:assert/strict";

type Edit = { start: number; end: number };
const COMMENT = "<!-- __vize_native_key_refusal -->";
const owned = /^__vize_native_key_\d+$/u;

export function refusalSource(original: string): {
  text: string;
  insertion: number;
  bytes: number;
} {
  assert.equal(Buffer.byteLength(original), original.length, "fixed giant must be ASCII");
  assert.equal(original.includes("__vize_native_key_"), false);
  const insertion = original.lastIndexOf("</template>");
  assert.ok(insertion > 0 && original.indexOf("</template>") === insertion);
  return {
    text: original.slice(0, insertion) + COMMENT + original.slice(insertion),
    insertion,
    bytes: COMMENT.length,
  };
}

function point(position: number, edits: Edit[]): number {
  let removed = 0;
  for (const edit of edits) {
    if (position <= edit.start) break;
    assert.ok(position >= edit.end, "mapped endpoint inside removed compiler wrapper");
    removed += edit.end - edit.start;
  }
  return position - removed;
}

function pairs(ts: any, sf: any, statements: any[], names: Map<string, number>): number {
  assert.equal(statements.length % 2, 0);
  for (let index = 0; index < statements.length; index += 2) {
    const statement = statements[index],
      next = statements[index + 1];
    assert.ok(
      ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1,
    );
    assert.ok(statement.declarationList.flags & ts.NodeFlags.Const);
    const declaration = statement.declarationList.declarations[0];
    assert.ok(ts.isIdentifier(declaration.name) && owned.test(declaration.name.text));
    assert.equal(names.get(declaration.name.text), 2, "native check has an external consumer");
    const type = declaration.type;
    assert.ok(
      ts.isTypeReferenceNode(type) &&
        type.typeName.getText(sf) === "Partial" &&
        type.typeArguments?.length === 1,
    );
    const element = type.typeArguments[0];
    assert.ok(
      ts.isTypeReferenceNode(element) &&
        element.typeName.getText(sf) === "$NativeElement" &&
        element.typeArguments?.length === 1,
    );
    assert.ok(
      ts.isLiteralTypeNode(element.typeArguments[0]) &&
        ts.isStringLiteral(element.typeArguments[0].literal),
    );
    const value = declaration.initializer;
    assert.ok(ts.isObjectLiteralExpression(value) && value.properties.length === 1);
    const property = value.properties[0];
    assert.ok(ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name));
    const assignment = property.initializer;
    assert.ok(
      ts.isAsExpression(assignment) &&
        ts.isIdentifier(assignment.expression) &&
        assignment.expression.text === "undefined" &&
        assignment.type.kind === ts.SyntaxKind.NeverKeyword,
    );
    assert.ok(
      ts.isExpressionStatement(next) &&
        ts.isVoidExpression(next.expression) &&
        ts.isIdentifier(next.expression.expression),
    );
    assert.equal(next.expression.expression.text, declaration.name.text);
  }
  return statements.length / 2;
}

/** Prove the exact actual native implementation's 19×256+138 pure name packets. */
export function nativeChunks(ts: any, text: string, expectedChunks: number): Edit[] {
  assert.equal(
    Buffer.byteLength(text),
    text.length,
    "byte/UTF16 composition requires the fixed ASCII projection",
  );
  const sf = ts.createSourceFile(
    "App.vue.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  assert.equal(sf.parseDiagnostics.length, 0);
  const names = new Map<string, number>();
  let template: any;
  function visit(node: any): void {
    if (ts.isIdentifier(node) && owned.test(node.text))
      names.set(node.text, (names.get(node.text) ?? 0) + 1);
    if (ts.isFunctionExpression(node) && node.name?.text === "__template") {
      assert.equal(template, undefined);
      template = node;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(template);
  assert.equal(names.size, 5002);
  for (const count of names.values()) assert.equal(count, 2);
  const chunks: any[] = [],
    edits: Edit[] = [];
  const statements = [...template.body.statements];
  let total = 0,
    lastIndex = -1;
  for (let index = 0; index < statements.length; index++) {
    const statement = statements[index];
    if (!ts.isExpressionStatement(statement) || !ts.isVoidExpression(statement.expression))
      continue;
    let expression = statement.expression.expression;
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    if (
      !ts.isArrowFunction(expression) ||
      expression.parameters.length ||
      expression.modifiers?.length ||
      !ts.isBlock(expression.body)
    )
      continue;
    const body = [...expression.body.statements];
    // The giant also has 1000 event-handler arrows. They are not ours.
    if (
      !body.length ||
      !ts.isVariableStatement(body[0]) ||
      !owned.test(body[0].declarationList.declarations[0]?.name?.text ?? "")
    )
      continue;
    const count = pairs(ts, sf, body, names);
    if (chunks.length) assert.equal(index, lastIndex + 1, "native packets are not adjacent");
    assert.equal(count, chunks.length < 19 ? 256 : 138);
    const start = text.lastIndexOf("\n", statement.getStart(sf) - 1) + 1;
    const openingEnd = expression.body.getStart(sf) + 2;
    const closingStart = text.lastIndexOf("\n", expression.body.end - 2) + 1;
    const end = statement.end + (text[statement.end] === "\n" ? 1 : 0);
    assert.match(text.slice(start, openingEnd), /^(?:  )?void \(\(\) => \{\n$/u);
    assert.match(text.slice(closingStart, end), /^(?:  )?\}\);\n$/u);
    edits.push({ start, end: openingEnd }, { start: closingStart, end });
    chunks.push(statement);
    total += count;
    lastIndex = index;
  }
  assert.equal(chunks.length, expectedChunks, "unsplit fallback cannot qualify the candidate");
  if (expectedChunks) assert.equal(total, 5002);
  else {
    const flat = statements.filter(
      (statement: any) =>
        ts.isVariableStatement(statement) &&
        owned.test(statement.declarationList.declarations[0]?.name?.text ?? ""),
    );
    assert.equal(flat.length, 5002, "refusal must preserve every native name check");
  }
  return edits.sort((a, b) => a.start - b.start);
}

function generatedInverse(result: any, edits: Edit[]): any {
  const inverse = structuredClone(result);
  let last = 0,
    text = "";
  for (const edit of edits) {
    text += result.text.slice(last, edit.start);
    last = edit.end;
  }
  inverse.text = text + result.text.slice(last);
  for (const tuple of inverse.mappings) {
    const end = point(tuple[0] + tuple[1], edits);
    tuple[0] = point(tuple[0], edits);
    tuple[1] = end - tuple[0];
  }
  for (const tuple of inverse.diagnosticDirectives?.directives ?? []) {
    tuple[2] = point(tuple[2], edits);
    tuple[3] = point(tuple[3], edits);
  }
  for (const link of inverse.semanticLinks ?? [])
    for (const side of ["source", "target"]) {
      const start = `${side}Start`,
        length = `${side}Length`,
        end = point(link[start] + link[length], edits);
      link[start] = point(link[start], edits);
      link[length] = end - link[start];
    }
  return inverse;
}

/** Compose generated-wrapper contraction with the later authored-source insertion inverse. */
export function requireNativeInverse(
  ts: any,
  original: string,
  admitted: any,
  refused: any,
): unknown {
  const source = refusalSource(original);
  const edits = nativeChunks(ts, admitted.text, 20);
  nativeChunks(ts, refused.text, 0);
  const control = structuredClone(refused);
  const undo = (position: number): number => {
    if (position <= source.insertion) return position;
    assert.ok(
      position >= source.insertion + source.bytes,
      "mapped endpoint inside refusal comment",
    );
    return position - source.bytes;
  };
  for (const tuple of control.mappings) {
    const end = undo(tuple[2] + tuple[3]);
    tuple[2] = undo(tuple[2]);
    tuple[3] = end - tuple[2];
  }
  for (const tuple of control.diagnosticDirectives?.directives ?? []) {
    const end = undo(tuple[0] + tuple[1]);
    tuple[0] = undo(tuple[0]);
    tuple[1] = end - tuple[0];
  }
  for (const diagnostic of control.diagnostics ?? []) {
    const end = undo(diagnostic.start + diagnostic.length);
    diagnostic.start = undo(diagnostic.start);
    diagnostic.length = end - diagnostic.start;
  }
  const inverse = generatedInverse(admitted, edits);
  assert.deepEqual(
    inverse,
    control,
    "complete native text/mapping/directive packet changed beyond the two exact inverses",
  );
  return {
    sourceInsertion: source,
    chunks: 20,
    nativePairs: 5002,
    generatedEdits: edits,
    wholePacketInverseExact: true,
  };
}
