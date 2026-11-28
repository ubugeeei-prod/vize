/** Keep generated SFC type references within the package's declared Vue peer. */
import assert from "node:assert/strict";
import ts from "typescript";
import { Rolldown, type TsdownPlugin } from "vite-plus/pack";

// These are the exact public core types emitted by the pinned SFC producer.
// Vue reexports them unchanged through runtime-dom; new shapes need review.
const publicTypes = new Set([
  "ComponentOptionsMixin",
  "ComponentProvideOptions",
  "DefineComponent",
  "PublicProps",
]);

/** Preserve every declaration byte except admitted inline import module names. */
export function publicVueDeclarationChunk(
  code: string,
  filename: string,
): { code: string; map: string; rewrites: number } | null {
  if (!/\.d\.[cm]?ts$/u.test(filename)) return null;
  const source = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number }[] = [];
  function visit(node: ts.Node): void {
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal) &&
      node.argument.literal.text === "@vue/runtime-core"
    ) {
      assert.ok(
        !node.isTypeOf &&
          !node.attributes &&
          node.qualifier &&
          ts.isIdentifier(node.qualifier) &&
          publicTypes.has(node.qualifier.text),
        "Unreviewed core declaration type must not be rewritten",
      );
      edits.push({
        start: node.argument.literal.getStart(source) + 1,
        end: node.argument.literal.end - 1,
      });
    } else if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "@vue/runtime-core"
    ) {
      assert.fail("Unreviewed core declaration module shape must not be rewritten");
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!edits.length) return null;
  const transformed = new Rolldown.RolldownMagicString(code);
  for (const { start, end } of edits) transformed.overwrite(start, end, "vue");
  return {
    code: transformed.toString(),
    map: transformed
      .generateMap({ hires: true, source: filename, includeContent: true })
      .toString(),
    rewrites: edits.length,
  };
}

/** Run after the DTS producer restores preserved external import() AST nodes. */
export function publicVueDeclarations(): TsdownPlugin {
  return {
    name: "fresco-public-vue-declarations",
    renderChunk: {
      order: "post",
      handler(code, chunk) {
        const result = publicVueDeclarationChunk(code, chunk.fileName);
        if (!result) return null;
        this.info(`Public Vue declaration imports: ${result.rewrites} in ${chunk.fileName}`);
        return { code: result.code, map: result.map };
      },
    },
  };
}
