import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const req = createRequire(process.argv[2]);
const ts = req(process.argv[2]);
const inputs = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const rows = inputs.map((input) => {
  const sf = ts.createSourceFile(
    "Parent.vue.ts",
    input.virtualTs,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const imports = [],
    negative = [];
  const projection = input.projection;
  if (
    projection?.schema !== "vize.test.callback-cli-projection" ||
    projection.generatedSha256 !== createHash("sha256").update(input.virtualTs).digest("hex")
  )
    throw new Error("missing exact CLI projection custody");
  const authored = [...projection.source.matchAll(/:textConverter="([^"]*)"/g)];
  if (authored.length !== 1) throw new Error("unknown authored callback");
  const callback = authored[0][1];
  const sourceStart = authored[0].index + ':textConverter="'.length;
  const range = (value, bound) => {
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      !value.every(Number.isSafeInteger) ||
      value[0] < 0 ||
      value[1] < value[0] ||
      value[1] > bound
    )
      throw new Error("invalid complete projection interval");
    return value;
  };
  const mappings = projection.mappings.flatMap((row) => [row, ...row.subSpans]);
  for (const row of mappings) {
    range(row.generated, input.virtualTs.length);
    range(row.source, projection.source.length);
  }
  const canonical = mappings.filter(
    (row) =>
      row.source[0] === sourceStart &&
      row.source[1] === sourceStart + callback.length &&
      input.virtualTs.slice(...row.generated) === callback,
  );
  if (canonical.length !== 1) throw new Error("missing sole complete mapped callback");
  const unmapped = ([start, end]) =>
    mappings.every((row) => row.generated[1] <= start || end <= row.generated[0]);
  const constructorOwners = new Map();
  const point = (node) => {
    const p = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return { line: p.line + 1, column: p.character + 1 };
  };
  const stringMarkers = new Set(["direct_bad", "callback_bad"]);
  const missingMarkers = new Set(["directMissing", "callbackMissing"]);
  const ancestor = (node, predicate) => {
    for (let current = node; current; current = current.parent)
      if (predicate(current)) return current;
    return null;
  };
  const constructorOwner = (property) => {
    if (constructorOwners.has(property)) return constructorOwners.get(property);
    const object = property.parent;
    const construct = object.parent;
    if (!ts.isObjectLiteralExpression(object) || !ts.isNewExpression(construct)) return null;
    const declaration = ancestor(construct, ts.isVariableDeclaration);
    const comments = (ts.getLeadingCommentRanges(input.virtualTs, construct.pos) ?? []).map(
      (comment) => input.virtualTs.slice(comment.pos, comment.end),
    );
    if (
      !declaration ||
      !ts.isIdentifier(declaration.name) ||
      declaration.name.text !== "__vize_resolved_Formatter_props_0" ||
      construct.expression.getText(sf) !== "(undefined as unknown as typeof Formatter)" ||
      construct.arguments?.length !== 1 ||
      construct.arguments[0] !== object ||
      object.properties.length !== 1 ||
      object.properties[0] !== property ||
      !ts.isStringLiteral(property.name) ||
      property.name.text !== "textConverter" ||
      property.initializer.getText(sf) !== callback ||
      JSON.stringify(comments) !==
        JSON.stringify([
          "// @ts-ignore Inference-only constructor argument; canonical props own diagnostics.",
        ])
    )
      throw new Error("foreign constructor inference owner");
    const key = [property.name.getStart(sf), property.name.end];
    const value = [property.initializer.getStart(sf), property.initializer.end];
    if (!unmapped(key) || !unmapped(value))
      throw new Error("constructor inference overlaps an authored mapping");
    const owner = {
      kind: "constructor-inference",
      key,
      value,
      source: [sourceStart, sourceStart + callback.length],
    };
    constructorOwners.set(property, owner);
    return owner;
  };
  const owner = (node) => {
    const declaration = ancestor(node, ts.isVariableDeclaration);
    if (!declaration) {
      const statement = ancestor(node, ts.isExpressionStatement);
      if (statement && ts.isVoidExpression(statement.expression)) return "interpolation";
      throw new Error("unknown interpolation owner");
    }
    if (!ts.isIdentifier(declaration.name)) throw new Error("non-identifier negative owner");
    if (declaration.name.text === "__vize_prop_check_0_textConverter") return "checked-callback";
    if (declaration.name.text !== "__vize_resolved_Formatter_props_0")
      throw new Error("unknown callback owner");
    const property = ancestor(node, ts.isPropertyAssignment);
    if (!property || !ts.isStringLiteral(property.name) || property.name.text !== "textConverter")
      throw new Error("unknown inference property");
    if (constructorOwner(property)) return "constructor-inference";
    const comments = (ts.getLeadingCommentRanges(input.virtualTs, property.pos) ?? []).map(
      (range) => input.virtualTs.slice(range.pos, range.end),
    );
    if (
      JSON.stringify(comments) !==
      JSON.stringify([
        "// @ts-ignore Inference-only callback prop; mapped prop owner checks diagnostics.",
      ])
    )
      throw new Error("unguarded inference copy");
    if (point(property).line !== point(node).line)
      throw new Error("inference diagnostic escaped the single ignored line");
    return "inference-only";
  };
  function visit(node) {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteral(node.name) &&
      node.name.text === "textConverter"
    )
      constructorOwner(node);
    if (ts.isImportDeclaration(node) && node.moduleSpecifier.text === "./Formatter.vue.ts")
      imports.push({ ...point(node.moduleSpecifier), text: node.moduleSpecifier.text });
    if (
      ts.isStringLiteral(node) &&
      stringMarkers.has(node.text) &&
      ts.isCallExpression(node.parent) &&
      ts.isPropertyAccessExpression(node.parent.expression) &&
      node.parent.expression.name.text === "repeat"
    )
      negative.push({
        ...point(node),
        owner: owner(node),
        marker: "'" + node.text + "'",
        code: 2345,
        message: "Argument of type 'string' is not assignable to parameter of type 'number'.",
      });
    if (ts.isPropertyAccessExpression(node) && missingMarkers.has(node.name.text))
      negative.push({
        ...point(node.name),
        owner: owner(node),
        marker: node.name.text,
        code: 2339,
        message: "Property '" + node.name.text + "' does not exist on type 'Priority'.",
      });
    ts.forEachChild(node, visit);
  }
  visit(sf);
  if (constructorOwners.size !== 1) throw new Error("missing exact constructor inference copy");
  negative.sort((a, b) => a.line - b.line || a.column - b.column);
  return {
    phase: input.phase,
    imports,
    negative,
    constructorOwners: [...constructorOwners.values()],
    parseDiagnostics: sf.parseDiagnostics.map((d) => ({
      code: d.code,
      start: d.start,
      length: d.length,
      messageText: d.messageText,
    })),
  };
});
console.log(JSON.stringify({ typescript: ts.version, rows }));
