/**
 * JSX in an SFC's `<script lang="jsx">` or `<script lang="tsx">` block.
 *
 * The SFC compiler keeps that JSX in its output, as @vue/compiler-sfc does.
 * @vitejs/plugin-vue then serves the script as its own `lang.tsx` submodule
 * for @vitejs/plugin-vue-jsx to lower, but Vize emits the whole SFC as one
 * module, so nothing downstream would lower it. The compiled module is lowered
 * here instead, with the options standalone `.jsx`/`.tsx` modules use.
 */

import { parseSfc } from "@vizejs/native";
import { LINE_BREAK, type SfcErrorDetail } from "../compile-error.ts";
import { compileJsxModule, VizeSfcCompileError, type JsxCompileFileOptions } from "../compiler.ts";
import { composeSourceMaps, parseSourceMap, type SourceMapV3 } from "../utils/source-map.ts";
import type { CompiledModule } from "../types.ts";
import type { VizePluginState } from "./state.ts";

// Matches wherever a `jsx` or `tsx` lang attribute could be, and in more places
// besides, so a source it does not match cannot hold a JSX script block.
const JSX_LANG = /\blang\s*=\s*["']?[jt]sx\b/;
const SCRIPT_OPEN = /<script(?=\s)/g;
// One attribute of an opening tag, read as the SFC parser reads it. A quote
// opens a value only right after `=`, and a `>` inside a quoted value does not
// end the tag. A stray `=` before a name is skipped, as the parser skips it.
const TAG_ATTRIBUTE = /[\s=]*([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|([^\s>/]*)))?/y;

/** The `lang` of the opening tag whose attributes start at `from`. */
function openingTagLang(source: string, from: number): string | undefined {
  let lang: string | undefined;
  TAG_ATTRIBUTE.lastIndex = from;
  for (let match = TAG_ATTRIBUTE.exec(source); match; match = TAG_ATTRIBUTE.exec(source)) {
    // The parser keeps the last of repeated attributes.
    if (match[1] === "lang") lang = match[2] ?? match[3] ?? match[4];
  }
  return lang;
}

/** A JSX-bearing script block: its language and the line its tag opens on. */
export interface SfcJsxScript {
  lang: "jsx" | "tsx";
  line: number;
}

/**
 * The SFC's JSX-bearing script block, or `null`. One pattern test is all an
 * SFC without such a block pays; only a source it matches has its script tags
 * read. Vue rejects script blocks of different languages, so the first block
 * found names the language of both.
 */
export function findSfcJsxScript(source: string): SfcJsxScript | null {
  if (!JSX_LANG.test(source)) return null;
  for (const tag of source.matchAll(SCRIPT_OPEN)) {
    const lang = openingTagLang(source, tag.index + "<script".length);
    if (lang === "jsx" || lang === "tsx") {
      return { lang, line: source.slice(0, tag.index).split(LINE_BREAK).length };
    }
  }
  return null;
}

// The SFC compiler's own runtime-helper imports. The JSX compiler rejects any
// authored binding that is spelled like one of its helpers, and these are the
// same `vue` exports under the same names, so they are set aside while the
// JSX is lowered and merged with the JSX helper imports afterwards.
const HELPER_IMPORT = /^import \{ ([^{}\n]+) \} from (["'])vue\2;?[ \t]*$/gm;
const HELPER_SPECIFIER = /^[\w$]+ as (_[\w$]+)$/;
const HELPER_PLACEHOLDER = /\/\*vize-sfc-helpers:(\d+)\*\//g;

/** Each specifier with its local name, or `null` when one is not a helper. */
function helperSpecifiers(list: string): [specifier: string, local: string][] | null {
  const specifiers: [string, string][] = [];
  for (const specifier of list.split(", ")) {
    const local = HELPER_SPECIFIER.exec(specifier)?.[1];
    if (local === undefined) return null;
    specifiers.push([specifier, local]);
  }
  return specifiers;
}

const blank = (text: string) => text.replace(/[^\r\n\u2028\u2029]/g, " ");

/**
 * The errors of the authored scripts, at their place in the SFC.
 *
 * An error met while lowering the assembled module sits in code its author
 * never saw. Only then is each script compiled again as it is written, with the
 * file before it blanked out so that every line and column stays. The SFC
 * parser finds them, so a script inside a comment is not one.
 */
function authoredErrors(
  filePath: string,
  source: string,
  options: JsxCompileFileOptions,
): SfcErrorDetail[] {
  const { script, scriptSetup } = parseSfc(source, { filename: filePath });
  // The parser's offsets are UTF-8 bytes.
  const bytes = Buffer.from(source);
  const errors: SfcErrorDetail[] = [];
  for (const block of [script, scriptSetup]) {
    if (!block) continue;
    const { start, end } = block.loc;
    const authored = blank(bytes.toString("utf8", 0, start)) + bytes.toString("utf8", start, end);
    try {
      compileJsxModule(filePath, authored, options);
    } catch (error) {
      if (!(error instanceof VizeSfcCompileError)) throw error;
      errors.push(...(error.details ?? []));
    }
  }
  return errors;
}

/**
 * Lower the JSX in an assembled SFC module, keeping its map pointed at the
 * `.vue` file. JSX diagnostics fail the compile like SFC diagnostics do.
 */
export function lowerSfcJsx(
  state: Pick<VizePluginState, "fileCompilerOptions" | "mergedOptions" | "logger">,
  filePath: string,
  script: SfcJsxScript,
  emitted: { code: string; map: SourceMapV3 | null },
  {
    ssr,
    logWarnings = true,
    compiled,
    source,
  }: {
    ssr: boolean;
    logWarnings?: boolean;
    compiled: Pick<CompiledModule, "code" | "scopeId" | "hasScoped">;
    /** The SFC as its author wrote it, where an error is shown. */
    source: string;
  },
): { code: string; map: SourceMapV3 | null } {
  const setAside: [string, string][][] = [];
  // A script-only Vapor component gets a generated marker and default
  // export, followed by any HMR code. Keep that suffix outside the JSX
  // pass so only authored references participate in component escape checks.
  // Style imports and custom blocks are written into the compiled code itself,
  // so the marker is found by its own line rather than by the code before it.
  const marker = "\n_sfc_main.__vapor = true\n";
  const generated = !ssr && compiled.code.endsWith(`${marker}export default _sfc_main`);
  const start = generated ? emitted.code.lastIndexOf(marker) : -1;
  const end = start < 0 ? emitted.code.length : start;
  const suffix = emitted.code.slice(end);
  // Each helper import becomes a placeholder on its own line, so the lines the
  // SFC map describes stay where they are.
  const masked = emitted.code.slice(0, end).replace(HELPER_IMPORT, (line, list: string) => {
    const specifiers = helperSpecifiers(list);
    if (!specifiers) return line;
    setAside.push(specifiers);
    return `/*vize-sfc-helpers:${setAside.length - 1}*/`;
  });

  // A problem that has no place in the authored script points at its block.
  const where = `in <script lang="${script.lang}"> (line ${script.line})`;
  let lowered: ReturnType<typeof compileJsxModule>;
  let options: JsxCompileFileOptions | undefined;
  try {
    // Client builds use the same options, in the same precedence, as a
    // standalone `.tsx` module. The SFC's server render renders VNodes, and
    // Vapor JSX output needs the DOM, so SSR always takes the VDOM output.
    const fileOptions = state.fileCompilerOptions?.(filePath) ?? state.mergedOptions;
    options = {
      jsxMode: ssr ? "vdom" : fileOptions.jsxMode,
      jsxCompat: fileOptions.jsxCompat,
      vapor: ssr ? false : (fileOptions.vapor ?? false),
      ssr,
      lang: script.lang,
      sourceMap: emitted.map !== null,
      hostScope:
        generated && compiled.hasScoped
          ? { component: "_sfc_main", scopeId: `data-v-${compiled.scopeId}` }
          : undefined,
    };
    lowered = compileJsxModule(filePath, masked, options);
  } catch (error) {
    if (!(error instanceof VizeSfcCompileError)) throw error;
    const authored = authoredErrors(filePath, source, {
      ...options,
      sourceMap: false,
      hostScope: undefined,
    });
    const details = error.diagnostics.map((diagnostic) => {
      const index = authored.findIndex(({ message }) => message === diagnostic);
      return authored.splice(index, index < 0 ? 0 : 1)[0] ?? { message: `${diagnostic} ${where}` };
    });
    throw new VizeSfcCompileError(
      filePath,
      details.map(({ message }) => message),
      { details, source },
    );
  }

  // What remains of this pattern is the JSX compiler's helper preamble.
  const imported = new Map<string, string>();
  for (const [, list] of lowered.code.matchAll(HELPER_IMPORT)) {
    for (const [specifier, local] of helperSpecifiers(list) ?? []) imported.set(local, specifier);
  }
  // A same-line substitution, so the lowered map still holds.
  const code = lowered.code.replace(HELPER_PLACEHOLDER, (_, index: string) => {
    const kept: string[] = [];
    for (const [specifier, local] of setAside[Number(index)] ?? []) {
      const preamble = imported.get(local);
      if (preamble === undefined) kept.push(specifier);
      // An authored import can share a helper's local name, such as
      // `ref as _createElementVNode`. Dropping it would rebind every authored
      // use to the helper, so only the identical import is merged.
      else if (preamble !== specifier) {
        throw new VizeSfcCompileError(filePath, [
          `\`${specifier}\` from "vue" binds \`${local}\`, which JSX lowering imports as \`${preamble}\`; rename the local ${where}`,
        ]);
      }
    }
    return kept.length > 0 ? `import { ${kept.join(", ")} } from "vue"` : "";
  });

  if (logWarnings) {
    for (const warning of lowered.warnings) state.logger.warn(`Warning in ${filePath}: ${warning}`);
  }
  const loweredMap = parseSourceMap(lowered.map);
  return {
    code: code + suffix,
    map: emitted.map && loweredMap ? composeSourceMaps(loweredMap, emitted.map) : null,
  };
}
