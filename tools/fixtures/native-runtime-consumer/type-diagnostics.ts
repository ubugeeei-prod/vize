import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type ts from "typescript";

// Use the actual installed Vue checker graph, never a monorepo/global compiler alias.
const require = createRequire(import.meta.url);
const checker = createRequire(require.resolve("vue-tsc/package.json"));
const typescript = checker("typescript") as typeof ts;
const vue = checker("@vue/language-core") as typeof import("@vue/language-core");
const volar = checker("@volar/typescript") as typeof import("@volar/typescript");
const [project, destination] = process.argv.slice(2);
assert(project && destination);
const root = process.cwd();
const configPath = path.resolve(project);
const raw = typescript.readConfigFile(configPath, typescript.sys.readFile);
assert.equal(raw.error, undefined);
const vueOptions = vue.createParsedCommandLine(typescript, typescript.sys, configPath).vueOptions;
const parsed = typescript.parseJsonConfigFileContent(
  raw.config,
  typescript.sys,
  path.dirname(configPath),
  {},
  configPath,
  undefined,
  vue.getAllExtensions(vueOptions).map((extension) => ({
    extension,
    isMixedContent: true,
    scriptKind: typescript.ScriptKind.Deferred,
  })),
);
const createProgram = volar.proxyCreateProgram(
  typescript,
  typescript.createProgram,
  (ts, options) => ({
    languagePlugins: [vue.createVueLanguagePlugin(ts, options.options, vueOptions, (id) => id)],
  }),
);
assert.equal(parsed.options.noErrorTruncation, true, "Complete compiler type text is required.");
for (const option of [
  "strict",
  "isolatedModules",
  "verbatimModuleSyntax",
  "erasableSyntaxOnly",
  "noEmit",
] as const)
  assert.equal(parsed.options[option], true, `Installed type checking requires ${option}.`);
// vue-tsc's CLI extends TypeScript's supported-extension tables before this
// official Volar proxy runs. Its direct structured host must likewise admit the
// Vue plugin's non-TypeScript root files, as the owning language service does.
const options = { ...parsed.options, allowNonTsExtensions: true };
const program = createProgram({
  rootNames: parsed.fileNames,
  options,
  host: typescript.createCompilerHost(options),
});

function message(value: ts.DiagnosticRelatedInformation["messageText"]): unknown {
  if (typeof value === "string") return value.replaceAll(root, "<consumer>");
  return {
    text: value.messageText.replaceAll(root, "<consumer>"),
    code: value.code,
    category: value.category,
    ...(value.next ? { next: value.next.map(message) } : {}),
  };
}
function packet(value: ts.DiagnosticRelatedInformation): unknown {
  const file = value.file;
  const start = value.start;
  const end = start === undefined || value.length === undefined ? undefined : start + value.length;
  return {
    code: value.code,
    category: value.category,
    ...(file ? { file: path.relative(root, file.fileName).split(path.sep).join("/") } : {}),
    ...(file && start !== undefined && end !== undefined
      ? {
          start,
          end,
          startLocation: file.getLineAndCharacterOfPosition(start),
          endLocation: file.getLineAndCharacterOfPosition(end),
          text: file.text.slice(start, end),
        }
      : {}),
    message: message(value.messageText),
    ...("relatedInformation" in value && Array.isArray(value.relatedInformation)
      ? { relatedInformation: value.relatedInformation.map(packet) }
      : {}),
  };
}
const diagnostics = [...parsed.errors, ...typescript.getPreEmitDiagnostics(program)];
writeFileSync(
  destination,
  JSON.stringify(
    {
      format: "vize.native-runtime.type-diagnostics",
      formatVersion: 1,
      typescript: typescript.version,
      diagnostics: diagnostics
        .map(packet)
        .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
    },
    null,
    2,
  ) + "\n",
);
console.log(
  typescript.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => root,
    getNewLine: () => "\n",
  }),
);
