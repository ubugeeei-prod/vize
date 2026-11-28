import assert from "node:assert/strict";
import ts from "typescript";

assert.equal(ts.version, "6.0.3", "the HMR oracle requires the pinned consumer TypeScript parser");

export interface GraphDependency {
  url: string;
  id: string | null;
  lastHMRTimestamp: number;
}

export interface ModuleGraphSnapshot {
  requestedUrl: string;
  url: string;
  id: string | null;
  importedModules: GraphDependency[];
}

export interface HmrWitness {
  specifier: string;
  span: { start: number; end: number };
  canonicalSpecifier: string;
  canonicalUrl: string;
  dependencyUrl: string;
  id: string | null;
  lastHMRTimestamp: number;
}

// These lookup rules are the pinned Vite 8.4.0 removeTimestampQuery,
// removeImportQuery and unwrapId rules. This fixture's config.base is '/'.
function graphUrl(specifier: string): string {
  const withoutTimestamp = specifier.replace(/(\?|&)t=\d{13}(?:&|$)/, "$1").replace(/[?&]$/, "");
  const withoutImport = withoutTimestamp
    .replace(/(\?|&)import=?(?:&|$)/, "$1")
    .replace(/[?&]$/, "");
  return withoutImport.startsWith("/@id/")
    ? withoutImport.slice("/@id/".length).replace("__x00__", "\0")
    : withoutImport;
}

function specifiers(code: string): { value: string; start: number; end: number }[] {
  const source = ts.createSourceFile(
    "transformed-module.js",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const result: { value: string; start: number; end: number }[] = [];
  const add = (literal: ts.StringLiteral) =>
    result.push({
      value: literal.text,
      start: literal.getStart(source) + 1,
      end: literal.getEnd() - 1,
    });
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      add(node.moduleSpecifier);
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    )
      add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result.sort((left, right) => left.start - right.start);
}

export function canonicalizeHmr(
  code: string,
  graph?: ModuleGraphSnapshot,
): { code: string; witnesses: HmrWitness[] } {
  const witnesses: HmrWitness[] = [];
  for (const specifier of specifiers(code)) {
    const timestamps = [...specifier.value.matchAll(/([?&])t=([^&#]*)(?=&|$)/g)];
    if (timestamps.length === 0) continue;
    assert.equal(timestamps.length, 1, "ambiguous HMR timestamp query");
    const timestamp = timestamps[0];
    assert.match(timestamp[2], /^\d{13}$/, "HMR timestamp must have exactly 13 digits");
    assert.equal(
      code.slice(specifier.start, specifier.end),
      specifier.value,
      "escaped HMR timestamp is not an authenticated Vite injection",
    );
    assert.ok(graph, "HMR timestamp requires the transformed module's graph snapshot");
    const canonicalUrl = graphUrl(specifier.value);
    const matches = graph.importedModules.filter((dependency) => dependency.url === canonicalUrl);
    assert.equal(
      matches.length,
      1,
      `HMR timestamp needs exactly one imported graph dependency: ${canonicalUrl}`,
    );
    const dependency = matches[0];
    assert.equal(
      String(dependency.lastHMRTimestamp),
      timestamp[2],
      "HMR timestamp differs from its imported graph dependency",
    );
    assert.ok(Number.isSafeInteger(dependency.lastHMRTimestamp) && dependency.lastHMRTimestamp > 0);
    const at = timestamp.index;
    const end = at + timestamp[0].length;
    // Remove only this segment and its own separator. An unrelated trailing
    // separator or user query is preserved in the canonical module body.
    const canonicalSpecifier =
      timestamp[1] === "?" && specifier.value[end] === "&"
        ? specifier.value.slice(0, at + 1) + specifier.value.slice(end + 1)
        : specifier.value.slice(0, at) + specifier.value.slice(end);
    witnesses.push({
      specifier: specifier.value,
      span: { start: specifier.start, end: specifier.end },
      canonicalSpecifier,
      canonicalUrl,
      dependencyUrl: dependency.url,
      id: dependency.id,
      lastHMRTimestamp: dependency.lastHMRTimestamp,
    });
  }
  let canonical = code;
  for (const witness of [...witnesses].reverse())
    canonical =
      canonical.slice(0, witness.span.start) +
      witness.canonicalSpecifier +
      canonical.slice(witness.span.end);
  return { code: canonical, witnesses };
}
