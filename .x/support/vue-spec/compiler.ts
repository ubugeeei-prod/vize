import { createRequire } from "node:module";
import path from "node:path";

import { pklComment, pklName, pklString } from "../pkl-text.ts";
import { SOURCE_NOTE } from "./files.ts";

/** One official release per line of Vue, and the package that installs it. */
const RELEASES = [
  { line: "3.5", from: "tests/package.json", name: "vue-bind-style-oracle", vapor: false },
  { line: "3.6", from: "ui/core/package.json", name: "vue-vapor-runtime-supported", vapor: true },
] as const;

/** What a template is compiled to. */
type OutputName = "vapor" | "vdom" | "ssr";

type Options = Readonly<Record<string, boolean>>;

interface SpecCase {
  readonly id: string;
  readonly name: string;
  readonly input: string;
  readonly options?: Options;
}

interface Topic {
  readonly kind: "template" | "component";
  readonly outputs: readonly OutputName[];
  readonly cases: readonly SpecCase[];
}

interface SpecError {
  readonly code: string | null;
  readonly message: string;
  readonly start: number | null;
  readonly end: number | null;
}

interface CompileError {
  readonly code?: number | string;
  readonly message: string;
  readonly loc?: { readonly start?: { offset: number }; readonly end?: { offset: number } };
}

interface Result {
  readonly errors: readonly SpecError[];
  readonly code?: string;
  readonly bindings?: Readonly<Record<string, string>>;
  readonly render?: string;
}

function loadRelease(root: string, release: (typeof RELEASES)[number]) {
  const fromHost = createRequire(path.join(root, release.from));
  const fromVue = createRequire(fromHost.resolve(`${release.name}/package.json`));
  const fromSfc = createRequire(fromVue.resolve("@vue/compiler-sfc"));
  const sfc = fromVue("@vue/compiler-sfc");
  const dom = fromSfc("@vue/compiler-dom");
  const names: Readonly<Record<number, string>> = { ...dom.ErrorCodes, ...dom.DOMErrorCodes };

  // A syntax error of an expression carries Babel's position, which has no offset.
  const toError = ({ code, message, loc }: CompileError): SpecError => ({
    code: typeof code === "number" ? (names[code] ?? null) : null,
    message: message.split("\n")[0]!,
    start: loc?.start?.offset ?? null,
    end: loc?.end?.offset ?? null,
  });

  /** Runs one compiler; output of an input with errors is not part of the spec. */
  const attempt = (
    run: (onError: (error: CompileError) => void) => Omit<Result, "errors">,
  ): Result => {
    const errors: SpecError[] = [];
    try {
      const output = run((error) => errors.push(toError(error)));
      return errors.length > 0 ? { errors } : { errors, ...output };
    } catch (error) {
      // Some invalid inputs make the official compiler itself throw.
      if (errors.length === 0) errors.push(toError(error as CompileError));
      return { errors };
    }
  };

  const compilers = {
    vapor: release.vapor ? fromSfc("@vue/compiler-vapor") : undefined,
    vdom: dom,
    ssr: fromSfc("@vue/compiler-ssr"),
  };

  const template = (name: OutputName, input: string, options?: Options) =>
    attempt((onError) => ({
      code: compilers[name].compile(input, {
        mode: "module",
        prefixIdentifiers: true,
        ...options,
        onError,
        onWarn: () => {},
      }).code,
    }));

  /** The options of the SFC compiler that select an output. */
  const target = (name: OutputName) => ({ ssr: name === "ssr", vapor: name === "vapor" });

  const render = (
    name: OutputName,
    descriptor: any,
    onError: (error: CompileError) => void,
  ): Omit<Result, "errors"> => {
    if (!descriptor.template) return {};
    const { code, errors } = sfc.compileTemplate({
      source: descriptor.template.content,
      ast: descriptor.template.ast,
      filename: "test.vue",
      id: "test",
      ...target(name),
      ssrCssVars: descriptor.cssVars,
    });
    for (const error of errors) onError(typeof error === "string" ? { message: error } : error);
    return { render: code };
  };

  const component = (name: OutputName, source: string): Result | undefined => {
    const { descriptor, errors } = sfc.parse(source, { filename: "test.vue", sourceMap: false });
    const { script, scriptSetup, cssVars } = descriptor;
    // Vapor has no Options API: a component with only a plain script stays on the
    // virtual DOM, also inside a Vapor app.
    if (name === "vapor" && script && !scriptSetup) return undefined;
    return attempt((onError) => {
      for (const error of errors) onError(error);
      if (errors.length > 0) return {};
      if (!script && !scriptSetup) return render(name, descriptor, onError);
      const { content, bindings } = sfc.compileScript(descriptor, {
        id: "test",
        inlineTemplate: true,
        vapor: name === "vapor",
        templateOptions: { ssr: name === "ssr", ssrCssVars: cssVars },
      });
      const compiled = { code: content, bindings: { ...bindings } };
      return scriptSetup ? compiled : { ...compiled, ...render(name, descriptor, onError) };
    });
  };

  return {
    version: fromVue("./package.json").version as string,
    /** The result of one case, or nothing when Vue has no such output for it. */
    compile: (name: OutputName, kind: Topic["kind"], { input, options }: SpecCase) => {
      if (!compilers[name]) return undefined;
      return kind === "component" ? component(name, input) : template(name, input, options);
    },
  };
}

function writeResult(name: string, result: Result, replace: boolean): string[] {
  const lines = [`  ${name} ${replace ? "= new Dynamic " : ""}{`];
  if (result.errors.length > 0) {
    lines.push("    errors {");
    for (const error of result.errors) {
      lines.push("      new {");
      if (error.code != null) lines.push(`        code = ${pklString(error.code, 8)}`);
      lines.push(`        message = ${pklString(error.message, 8)}`);
      if (error.start != null) lines.push(`        start = ${error.start}`);
      if (error.end != null) lines.push(`        end = ${error.end}`);
      lines.push("      }");
    }
    lines.push("    }");
  }
  const text = (key: string, value: string): void => {
    const literal = pklString(value, 6);
    lines.push(
      ...(literal.includes("\n")
        ? [`    ${key} =`, `      ${literal}`]
        : [`    ${key} = ${literal}`]),
    );
  };
  if (result.code != null) text("code", result.code);
  if (result.bindings) {
    lines.push("    bindings {");
    for (const [key, value] of Object.entries(result.bindings)) {
      lines.push(`      ${pklName(key)} = ${pklString(value, 6)}`);
    }
    lines.push("    }");
  }
  if (result.render != null) text("render", result.render);
  return [...lines, "  }"];
}

/**
 * One results file. A later line of Vue amends the one before it, so its file
 * shows only what is new or different there.
 */
function writeResults(
  output: OutputName,
  file: string,
  { kind, cases }: Topic,
  results: readonly (Result | undefined)[],
  before: Before | undefined,
): string {
  const blocks = cases.flatMap(({ id, name, input }, index) => {
    const result = results[index];
    const known = before?.results[index];
    if (!result || JSON.stringify(result) === JSON.stringify(known)) return [];
    return [
      [
        ...pklComment(kind === "template" ? `${name}\n${input.trim()}` : name, 2),
        ...writeResult(pklName(id), result, known !== undefined),
      ].join("\n"),
    ];
  });
  const head = before
    ? `amends "../../../vue-${before.line}/${output}/${file}"\n`
    : `amends "../../../Results.pkl"\n\ntopic = import("../../../cases/${file}")\n`;
  const body = blocks.length > 0 ? `\nresults {\n${blocks.join("\n\n")}\n}\n` : "";
  return `${SOURCE_NOTE}${head}${body}`;
}

/** The results of the line of Vue before the current one. */
interface Before {
  readonly line: string;
  readonly results: readonly (Result | undefined)[];
}

/** Every results file of the compiler spec and its content, by path. */
export function compilerResults(root: string, topics: Record<string, Topic>): Map<string, string> {
  const files = new Map<string, string>();
  const before = new Map<string, Before>();
  const { warn } = console;
  console.warn = () => {};
  try {
    for (const release of RELEASES) {
      const vue = loadRelease(root, release);
      files.set(
        `vue-${release.line}/release.pkl`,
        `${SOURCE_NOTE}/// The exact release the results of Vue ${release.line} come from.\nvue = ${pklString(vue.version, 0)}\n`,
      );
      for (const [file, topic] of Object.entries(topics)) {
        for (const output of topic.outputs) {
          const results = topic.cases.map((item) => vue.compile(output, topic.kind, item));
          if (results.every((result) => result === undefined)) continue;
          const key = `${output}/${file}`;
          files.set(
            `vue-${release.line}/${key}`,
            writeResults(output, file, topic, results, before.get(key)),
          );
          before.set(key, { line: release.line, results });
        }
      }
    }
  } finally {
    console.warn = warn;
  }
  return files;
}
