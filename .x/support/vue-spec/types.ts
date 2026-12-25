import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { pklComment, pklName, pklString } from "../pkl-text.ts";
import { SOURCE_NOTE } from "./files.ts";
import { RELEASES } from "./releases.ts";

type Node = import("typescript").Node;

interface TypeCase {
  readonly id: string;
  readonly name: string;
  readonly input: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly options?: Readonly<Record<string, boolean>>;
}

interface Topic {
  readonly since: string;
  readonly cases: readonly TypeCase[];
}

interface Result {
  readonly errors: readonly { code: string; message: string; start: number; end: number }[];
  readonly types: readonly { name: string; type: string; start: number; end: number }[];
}

/** Loads TypeScript and the parts that `vue-tsc` is made of. */
function loadTools(root: string) {
  const fromTests = createRequire(path.join(root, "tests/package.json"));
  const fromVueTsc = createRequire(fromTests.resolve("vue-tsc/package.json"));
  return {
    ts: fromTests("typescript") as typeof import("typescript"),
    vueTsc: fromVueTsc("./package.json").version as string,
    core: fromVueTsc("@vue/language-core"),
    volar: fromVueTsc("@volar/typescript"),
    toGeneratedOffsets: fromVueTsc("@volar/typescript/lib/node/transform").toGeneratedOffsets,
  };
}

/** The offsets of what every `^?` of `input` points at. */
function queries(input: string): number[] {
  const found: number[] = [];
  let above = 0;
  let start = 0;
  for (const line of input.split("\n")) {
    if (/^\s*(?:\/\/|<!--)[\s^?]*\^\?/u.test(line)) {
      for (const { index } of line.matchAll(/\^\?/gu)) found.push(above + index);
    } else {
      above = start;
    }
    start += line.length + 1;
  }
  return found;
}

/** Checks `cases` as one program, the way `vue-tsc` does. */
function check(
  { ts, core, volar, toGeneratedOffsets }: ReturnType<typeof loadTools>,
  vue: { readonly directory: string; readonly target: number },
  cases: readonly TypeCase[],
  strictTemplates: boolean,
): Map<string, Result> {
  // The files exist only in memory, each case in a directory of its own.
  const directory = path.join(vue.directory, "spec").split(path.sep).join("/");
  const files = new Map<string, string>();
  for (const { id, input, files: others } of cases) {
    files.set(`${directory}/${id}/App.vue`, input);
    for (const [name, text] of Object.entries(others ?? {})) {
      files.set(`${directory}/${id}/${name}`, text);
    }
  }
  const options: import("typescript").CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    jsx: ts.JsxEmit.Preserve,
    types: [],
    paths: { vue: [vue.directory], "vue/*": [`${vue.directory}/*`] },
    noEmit: true,
    skipLibCheck: true,
    noErrorTruncation: true,
    // The order of a union must not depend on the other cases of the program.
    stableTypeOrdering: true,
    allowNonTsExtensions: true,
  };
  const vueOptions = core.getDefaultCompilerOptions(vue.target, "vue", strictTemplates);
  const read = (file: string) => files.get(file) ?? ts.sys.readFile(file);
  const snapshot = (file: string) => {
    const text = read(file);
    return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
  };
  const language = core.createLanguage(
    [
      core.createVueLanguagePlugin(ts, options, vueOptions, (id: string) => id),
      { getLanguageId: (file: string) => (file.endsWith(".vue") ? "vue" : "typescript") },
    ],
    new Map(),
    (file: string) => {
      const text = snapshot(file);
      if (text) language.scripts.set(file, text);
    },
  );
  const host: import("typescript").LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [...files.keys()],
    getScriptVersion: () => "1",
    getScriptSnapshot: snapshot,
    getCurrentDirectory: () => directory,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    fileExists: (file) => files.has(file) || ts.sys.fileExists(file),
    readFile: read,
    directoryExists: (name) => name.startsWith(directory) || ts.sys.directoryExists(name),
    getDirectories: (path) => ts.sys.getDirectories(path),
    readDirectory: (...args) => ts.sys.readDirectory(...args),
    realpath: (file) => (file.startsWith(directory) ? file : ts.sys.realpath!(file)),
  };
  // The Vue tools only resolve `.vue` files for a host that resolves modules itself.
  host.resolveModuleNameLiterals = (literals, file) =>
    literals.map(({ text }) => ts.resolveModuleName(text, file, options, host));
  volar.decorateLanguageServiceHost(ts, language, host);
  const generated = ts.createLanguageService(host);
  const { initialize, proxy } = volar.createProxyLanguageService(generated);
  initialize(language);
  const program = generated.getProgram()!;
  const checker = program.getTypeChecker();
  const service = proxy as import("typescript").LanguageService;

  const errors = (file: string): Result["errors"] =>
    [...service.getSyntacticDiagnostics(file), ...service.getSemanticDiagnostics(file)]
      .map(({ code, messageText, start, length }) => ({
        code: `TS${code}`,
        message: (typeof messageText === "string" ? messageText : messageText.messageText)
          .split(`${path.dirname(file)}/`)
          .join("./"),
        start: start!,
        end: start! + length!,
      }))
      .sort((a, b) => a.start - b.start || a.end - b.end || a.code.localeCompare(b.code));

  const typeText = (type: import("typescript").Type): string => {
    const { NoTruncation, InTypeAlias, UseAliasDefinedOutsideCurrentScope } = ts.TypeFormatFlags;
    const flags = NoTruncation | UseAliasDefinedOutsideCurrentScope;
    const text = checker.typeToString(type, undefined, flags);
    // The Vue tools name some types of a component themselves. Nobody wrote those names.
    return text.includes("__VLS_")
      ? checker.typeToString(type, undefined, flags | InTypeAlias)
      : text;
  };

  /** The type of the name at `position` of the input, and where the name is. */
  const typeAt = (id: string, file: string, input: string, position: number) => {
    const script = language.scripts.get(file);
    const service = script.generated.languagePlugin.typescript.getServiceScript(
      script.generated.root,
    );
    const offsets: Iterable<[number]> = toGeneratedOffsets(
      language,
      service,
      script,
      position,
      ({ semantic }: { semantic?: unknown }) => Boolean(semantic),
    );
    const source = program.getSourceFile(file)!;
    for (const [offset] of offsets) {
      const find = (node: Node): Node | undefined =>
        node.getStart(source) <= offset && offset < node.end
          ? (ts.forEachChild(node, find) ?? node)
          : undefined;
      const name = find(source);
      if (!name || !ts.isIdentifier(name)) continue;
      const start = position - (offset - name.getStart(source));
      const end = start + name.text.length;
      if (input.slice(start, end) !== name.text) continue;
      const type = checker.getTypeAtLocation(unwrapped(name, input.slice(end)) ?? name);
      return { name: name.text, type: typeText(type), start, end };
    }
    throw new Error(`${id}: no name above the ^? at ${position}`);
  };

  // A template reads a ref through a `.value` or a call that is not in the input.
  const unwrapped = (name: Node, after: string): Node | undefined => {
    const { parent } = name;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === name) {
      return parent.name.text === "value" && !/^\??\.value\b/u.test(after) ? parent : undefined;
    }
    return ts.isCallExpression(parent) &&
      parent.arguments[0] === name &&
      parent.expression.getText() === "__VLS_unwrap"
      ? parent
      : undefined;
  };

  return new Map(
    cases.map(({ id, input, files: others }) => {
      const file = `${directory}/${id}/App.vue`;
      for (const name of Object.keys(others ?? {})) {
        const [error] = errors(`${directory}/${id}/${name}`);
        if (error) throw new Error(`${id}: ${name} has an error: ${error.message}`);
      }
      const types = queries(input).map((position) => typeAt(id, file, input, position));
      return [id, { errors: errors(file), types }];
    }),
  );
}

function writeResult(id: string, { errors, types }: Result, replace: boolean): string[] {
  const lines = [`  ${id} ${replace ? "= new Dynamic " : ""}{`];
  if (types.length > 0) {
    lines.push("    types {");
    for (const { name, type, start, end } of types) {
      lines.push(
        "      new {",
        `        name = ${pklString(name, 8)}`,
        `        type = ${pklString(type, 8)}`,
        `        start = ${start}`,
        `        end = ${end}`,
        "      }",
      );
    }
    lines.push("    }");
  }
  if (errors.length > 0) {
    lines.push("    errors {");
    for (const { code, message, start, end } of errors) {
      lines.push(
        "      new {",
        `        code = ${pklString(code, 8)}`,
        `        message = ${pklString(message, 8)}`,
        `        start = ${start}`,
        `        end = ${end}`,
        "      }",
      );
    }
    lines.push("    }");
  }
  return [...lines, "  }"];
}

/** Every results file of the types spec and its content, by path. */
export function typeResults(root: string, topics: Record<string, Topic>): Map<string, string> {
  const files = new Map<string, string>();
  const tools = loadTools(root);
  let before: { readonly line: string; readonly results: Map<string, Result> } | undefined;
  for (const { line, from, name } of RELEASES) {
    const manifest = createRequire(path.join(root, from)).resolve(`${name}/package.json`);
    const { version } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { version: string };
    const vue = { directory: path.dirname(fs.realpathSync(manifest)), target: Number(line) };
    const present = Object.entries(topics).filter(([, { since }]) => since <= line);
    const all = present.flatMap(([, { cases }]) => cases);
    const strict = ({ options }: TypeCase): boolean => options?.strictTemplates ?? false;
    const results = new Map([
      ...check(
        tools,
        vue,
        all.filter((item) => !strict(item)),
        false,
      ),
      ...check(tools, vue, all.filter(strict), true),
    ]);
    files.set(
      `vue-${line}/release.pkl`,
      `${SOURCE_NOTE}/// The exact releases the results of Vue ${line} come from.\nvue = ${pklString(version, 0)}\n\n\`vue-tsc\` = ${pklString(tools.vueTsc, 0)}\n\ntypescript = ${pklString(tools.ts.version, 0)}\n`,
    );
    for (const [file, { since, cases }] of present) {
      const blocks = cases.flatMap(({ id, name: title }) => {
        const result = results.get(id)!;
        const known = before?.results.get(id) ?? { errors: [], types: [] };
        if (JSON.stringify(result) === JSON.stringify(known)) return [];
        const replace = known.errors.length + known.types.length > 0;
        return [[...pklComment(title, 2), ...writeResult(pklName(id), result, replace)].join("\n")];
      });
      const head =
        before && since !== line
          ? `amends "../../vue-${before.line}/${file}"\n`
          : `amends "../../Results.pkl"\n\ntopic = import("../../cases/${file}")\n`;
      const body = blocks.length > 0 ? `\nresults {\n${blocks.join("\n\n")}\n}\n` : "";
      files.set(`vue-${line}/${file}`, `${SOURCE_NOTE}${head}${body}`);
    }
    before = { line, results };
  }
  return files;
}
