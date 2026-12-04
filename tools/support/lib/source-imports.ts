import typescript from "typescript";
import { parse, type SFCParseResult } from "@vue/compiler-sfc";

/** Read module references with the TypeScript and SFC parsers used by the workspace. */
export function sourceImports(file: string, source: string): readonly string[] {
  if (/\.c[jt]s$/.test(file))
    throw new Error(`${file}: CommonJS source distribution is not supported`);
  const references = new Set<string>();
  const scripts: string[] = [];
  if (file.endsWith(".vue")) {
    const parsed: SFCParseResult = parse(source, { filename: file });
    if (parsed.errors.length) throw new Error(`${file}: ${parsed.errors.join("; ")}`);
    const { descriptor } = parsed;
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (block?.src) references.add(block.src);
      if (block?.content) scripts.push(block.content);
    }
    for (const style of descriptor.styles) {
      if (style.src) references.add(style.src);
    }
    if (descriptor.template?.src) references.add(descriptor.template.src);
  } else if (/\.[cm]?[jt]sx?$/.test(file)) {
    scripts.push(source);
  } else {
    throw new Error(`${file}: source distribution does not yet support this file type`);
  }
  for (const script of scripts) {
    const tree = typescript.createSourceFile(
      file.endsWith(".vue") ? `${file}.ts` : file,
      script,
      typescript.ScriptTarget.Latest,
      true,
    );
    const visit = (node: typescript.Node): void => {
      if (
        typescript.isImportEqualsDeclaration(node) ||
        (typescript.isCallExpression(node) &&
          typescript.isIdentifier(node.expression) &&
          node.expression.text === "require")
      ) {
        throw new Error(`${file}: CommonJS source distribution is not supported`);
      }
      if (
        (typescript.isImportDeclaration(node) || typescript.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        typescript.isStringLiteral(node.moduleSpecifier)
      ) {
        references.add(node.moduleSpecifier.text);
      } else if (
        typescript.isImportTypeNode(node) &&
        typescript.isLiteralTypeNode(node.argument) &&
        typescript.isStringLiteral(node.argument.literal)
      ) {
        references.add(node.argument.literal.text);
      } else if (
        typescript.isCallExpression(node) &&
        node.expression.kind === typescript.SyntaxKind.ImportKeyword
      ) {
        const argument = node.arguments[0];
        if (!argument || !typescript.isStringLiteral(argument)) {
          throw new Error(`${file}: dynamic source imports must use a literal path`);
        }
        references.add(argument.text);
      }
      typescript.forEachChild(node, visit);
    };
    visit(tree);
  }
  return [...references].sort();
}
