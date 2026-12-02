// #14280: qualify imported declaration effects independently of Vize's collector.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asRecord, asString, asStringArray } from "../../json-value.ts";
import { lexical, sha } from "./javascript-workspace-project.ts";
import type { CheckReport } from "./javascript-workspace-config.ts";

export interface DeclarationParser {
  ScriptTarget: { Latest: number };
  SyntaxKind: { ImportDeclaration: number; ExportDeclaration: number; EmptyStatement: number };
  sys: unknown;
  createSourceFile(
    file: string,
    source: string,
    target: number,
  ): {
    statements: readonly { kind: number }[];
  };
  preProcessFile(
    source: string,
    imports: boolean,
    javascript: boolean,
  ): {
    referencedFiles: { fileName: string }[];
    importedFiles: { fileName: string }[];
  };
  resolveModuleName(name: string, file: string, options: unknown, host: unknown): unknown;
}

/** Only the selected Nuxt manifest's reference graph owns these hidden declarations. */
export function ownedNuxtImportDeclarations(
  ts: DeclarationParser,
  app: string,
  selected: readonly string[],
  options: unknown,
) {
  const directory = path.join(app, ".nuxt");
  const manifest = path.join(directory, "nuxt.d.ts");
  if (!selected.some((file) => path.resolve(app, file) === manifest)) return [];
  const pending = [manifest];
  const seen = new Set<string>();
  const graph = [];
  for (const file of pending) {
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(file.startsWith(directory + path.sep));
    const source = fs.readFileSync(file, "utf8");
    const parsed = ts.preProcessFile(source, true, false);
    const references = parsed.referencedFiles.map(({ fileName }) =>
      path.resolve(path.dirname(file), fileName),
    );
    pending.push(...references.filter((target) => target.startsWith(directory + path.sep)));
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    const moduleOnly =
      parsed.importedFiles.length > 0 &&
      ast.statements.every((node) =>
        [
          ts.SyntaxKind.ImportDeclaration,
          ts.SyntaxKind.ExportDeclaration,
          ts.SyntaxKind.EmptyStatement,
        ].includes(node.kind),
      );
    // Nuxt's generated auto-import indexes have a separate mapper/stub contract.
    if (!moduleOnly || path.basename(file) === "imports.d.ts") continue;
    const imports = parsed.importedFiles.map(({ fileName }) => {
      const resolution = asRecord(ts.resolveModuleName(fileName, file, options, ts.sys));
      const resolved = asRecord(resolution.resolvedModule, fileName);
      const target = fs.realpathSync(asString(resolved.resolvedFileName));
      return { specifier: fileName, target, sha256: sha(fs.readFileSync(target)) };
    });
    graph.push({ file, source, sha256: sha(source), references, imports });
  }
  return graph.sort((a, b) => lexical(a.file, b.file));
}

/** Keep the immutable historical packets and qualify only owned import-only roots. */
export function importedDeclarationMembership(
  ts: DeclarationParser,
  app: string,
  stock: readonly { tsconfig: string; files: string[] }[],
  options: ReadonlyMap<string, unknown>,
  historical: CheckReport,
) {
  const graph = stock.map((program) => ({
    tsconfig: program.tsconfig,
    declarations: ownedNuxtImportDeclarations(
      ts,
      app,
      program.files,
      options.get(program.tsconfig),
    ),
  }));
  const current = structuredClone(historical);
  for (const value of current.programs) {
    const program = asRecord(value);
    const declarations =
      graph.find((entry) => entry.tsconfig === program.tsconfig)?.declarations ?? [];
    const files = asStringArray(program.files, "program.files");
    for (const declaration of declarations)
      files.push(path.relative(app, declaration.file).split(path.sep).join("/"));
    program.files = [...new Set(files)].sort(lexical);
  }
  return { historical, current, graph };
}
