/** The one generated constructor return; authored NoInfer types are never edited. */
import assert from "node:assert/strict";
import ts from "typescript";

export type ConstructorEdit = { start: number; end: number; text: string };

export function lazyConstructorEdits(
  source: string,
  inverse: boolean,
  maximum = 1,
): ConstructorEdit[] {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const candidates = parsed.statements.filter(
    (node): node is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(node) && node.name.text === "$ComponentConstructor",
  );
  assert.ok(candidates.length <= maximum, "the recorded compiler-owned constructor roster");
  return candidates.flatMap((declaration) => {
    if (!ts.isConstructorTypeNode(declaration.type)) return [];
    // An authored alias can have the same spelling. Only the complete generated
    // three-parameter signature owns this transition.
    if (
      declaration.type.typeParameters?.map((parameter) => parameter.name.text).join(",") !==
      "$AuthoredProps,$JsxProps,$JsxSource"
    )
      return [];
    assert.equal(declaration.type.parameters.length, 2);
    assert.equal(declaration.type.parameters[0]!.name.getText(parsed), "props");
    assert.equal(declaration.type.parameters[1]!.name.getText(parsed), "args");
    const result = declaration.type.type;
    if (inverse) {
      if (
        !ts.isTypeReferenceNode(result) ||
        !["NoInfer", "globalThis.NoInfer"].includes(result.typeName.getText(parsed))
      )
        return [];
      assert.ok(ts.isTypeReferenceNode(result));
      assert.equal(result.typeArguments?.length, 1);
      const argument = result.typeArguments[0]!;
      assert.ok(ts.isConditionalTypeNode(argument) || ts.isIntersectionTypeNode(argument));
      assert.ok(argument.getText(parsed).includes("$ComponentInstanceFor<"));
      assert.equal(
        source.slice(result.getStart(parsed), argument.getStart(parsed)),
        `${result.typeName.getText(parsed)}<`,
      );
      assert.equal(source.slice(argument.end, result.end), ">");
      return [
        { start: result.getStart(parsed), end: argument.getStart(parsed), text: "" },
        { start: argument.end, end: result.end, text: "" },
      ];
    }
    // Existing inner NoInfer and the public-instance metadata intersection remain intact.
    assert.ok(ts.isConditionalTypeNode(result) || ts.isIntersectionTypeNode(result));
    assert.ok(result.getText(parsed).includes("$ComponentInstanceFor<"));
    const intrinsic: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isTypeReferenceNode(node) &&
        ["NoInfer", "globalThis.NoInfer"].includes(node.typeName.getText(parsed)) &&
        node.typeArguments?.length === 1 &&
        ts.isTypeReferenceNode(node.typeArguments[0]!) &&
        node.typeArguments[0]!.typeName.getText(parsed) === "$ComponentInstanceFor"
      )
        intrinsic.push(node.typeName.getText(parsed));
      ts.forEachChild(node, visit);
    };
    visit(result);
    assert.equal(intrinsic.length, 1, "the existing owned bound-instance intrinsic");
    return [
      { start: result.getStart(parsed), end: result.getStart(parsed), text: `${intrinsic[0]}<` },
      { start: result.end, end: result.end, text: ">" },
    ];
  });
}

export function constructorBytePoint(source: string, edits: ConstructorEdit[], at: number): number {
  let delta = 0;
  for (const edit of edits) {
    const start = Buffer.byteLength(source.slice(0, edit.start));
    const end = Buffer.byteLength(source.slice(0, edit.end));
    assert.ok(at <= start || at >= end, "mapping cannot enter the inserted utility name");
    if (end <= at) delta += Buffer.byteLength(edit.text) - (end - start);
  }
  return at + delta;
}

export function applyConstructorEdits(source: string, edits: ConstructorEdit[]): string {
  let current = source;
  for (const edit of edits.toReversed())
    current = current.slice(0, edit.start) + edit.text + current.slice(edit.end);
  return current;
}

export function beforeLazyConstructorReturn(source: string): string {
  const edits = lazyConstructorEdits(source, true);
  const previous = applyConstructorEdits(source, edits);
  return previous.replace(
    /@vize-map: (\d+):(\d+) -> /gu,
    (_, start, end) =>
      `@vize-map: ${constructorBytePoint(source, edits, Number(start))}:${constructorBytePoint(source, edits, Number(end))} -> `,
  );
}

export function addLazyConstructorReturn(source: string): string {
  const edits = lazyConstructorEdits(source, false);
  const current = applyConstructorEdits(source, edits);
  return current.replace(
    /@vize-map: (\d+):(\d+) -> /gu,
    (_, start, end) =>
      `@vize-map: ${constructorBytePoint(source, edits, Number(start))}:${constructorBytePoint(source, edits, Number(end))} -> `,
  );
}

/** Complete native snapshots may contain several separately emitted modules. */
export function beforeLazyConstructorSnapshot(source: string): string {
  if (source.startsWith("{")) {
    const packet = JSON.parse(source);
    assert.ok(Array.isArray(packet.declarations));
    const declarations = packet.declarations.every((file: unknown) => typeof file === "string")
      ? packet.files
      : packet.declarations;
    assert.ok(Array.isArray(declarations));
    for (const declaration of declarations) {
      assert.equal(declaration.length, 2);
      assert.equal(typeof declaration[0], "string");
      assert.equal(typeof declaration[1], "string");
      if (declaration[1].includes("type $ComponentConstructor = new <")) {
        assert.ok(declaration[0].endsWith(".d.ts"));
        declaration[1] = beforeLazyConstructorReturn(declaration[1]);
      }
    }
    return JSON.stringify(packet, null, 2) + (source.endsWith("\n") ? "\n" : "");
  }
  if (source.startsWith("[") || source.startsWith("SfcTypeCheckResult {")) {
    try {
      const packets = JSON.parse(source);
      assert.ok(Array.isArray(packets));
      assert.equal(packets.length, 28);
      for (const packet of packets) {
        const transform = packet.transform;
        assert.equal(typeof transform.text, "string");
        const text: string = transform.text;
        const edits = lazyConstructorEdits(text, true);
        const point = (at: number) => constructorBytePoint(text, edits, at);
        for (const mapping of transform.mappings) {
          const start = point(mapping[0]);
          const end = point(mapping[0] + mapping[1]);
          mapping[0] = start;
          mapping[1] = end - start;
        }
        for (const directive of transform.diagnosticDirectives.directives) {
          directive[2] = point(directive[2]);
          directive[3] = point(directive[3]);
        }
        transform.text = applyConstructorEdits(text, edits);
      }
      return JSON.stringify(packets, null, 2) + (source.endsWith("\n") ? "\n" : "");
    } catch (error) {
      // A Rust Debug vector has tuple delimiters and JSON-compatible strings.
      if (!(error instanceof SyntaxError)) throw error;
    }
    return source.replace(/"(?:\\.|[^"\\])*"/gu, (literal) => {
      const text = JSON.parse(literal) as string;
      if (!text.includes("type $ComponentConstructor = new <")) return literal;
      return JSON.stringify(beforeLazyConstructorReturn(text));
    });
  }
  const count = [...source.matchAll(/type \$ComponentConstructor = /gu)].length;
  const edits = lazyConstructorEdits(source, true, count);
  const previous = applyConstructorEdits(source, edits);
  return previous.replace(
    /@vize-map: (\d+):(\d+) -> /gu,
    (_, start, end) =>
      `@vize-map: ${constructorBytePoint(source, edits, Number(start))}:${constructorBytePoint(source, edits, Number(end))} -> `,
  );
}
