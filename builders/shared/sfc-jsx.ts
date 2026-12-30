/** Lower JSX left in an assembled SFC module, before the host parses JavaScript. */
import { LINE_BREAK, type SfcErrorDetail } from "./code-frame.ts";
import type { ParseSfc } from "./sfc-src.ts";
import type { SourceMapV3 } from "./source-map.ts";

interface JsxSettings {
  jsxMode?: "vdom" | "vapor";
  jsxCompat?: "native" | "babel";
  vapor?: boolean;
}

interface CompileOptions extends JsxSettings {
  lang: "jsx" | "tsx";
  ssr: boolean;
  sourceMap: boolean;
  hostScope?: { component: string; scopeId: string };
}

interface Output {
  code: string;
  map: string | null;
  warnings: string[];
}

interface Host {
  // Filtered builds can install just the adapter and link shared sources.
  // Let the adapter bundle the tokenizer from its own dev dependencies.
  tokenize: (code: string, options: { jsx: true }) => Iterable<{ type: string; value: string }>;
  parseSfc: ParseSfc;
  compile: (
    code: string,
    options: CompileOptions,
  ) => Output | { errors: readonly string[]; errorDetails?: readonly SfcErrorDetail[] };
  fail: (problem: SfcErrorDetail[] | string) => never;
}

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
export function findSfcJsxScript(
  source: string,
  parse: (source: string) => Pick<ReturnType<ParseSfc>, "script" | "scriptSetup">,
): SfcJsxScript | null {
  if (!JSX_LANG.test(source)) return null;
  // A comment can contain a script tag, and a quoted value can contain "<!--".
  // Only ask the host parser for real tag offsets when a match is ambiguous.
  const comment = source.indexOf("<!--");
  let starts: number[] | undefined;
  for (const tag of source.matchAll(SCRIPT_OPEN)) {
    const lang = openingTagLang(source, tag.index + "<script".length);
    if (lang === "jsx" || lang === "tsx") {
      if (comment !== -1 && comment < tag.index) {
        if (!starts) {
          const { script, scriptSetup } = parse(source);
          const bytes = Buffer.from(source);
          starts = [script, scriptSetup].flatMap((block) =>
            block ? [bytes.toString("utf8", 0, block.loc.tagStart).length] : [],
          );
        }
        if (!starts.includes(tag.index)) continue;
      }
      return { lang, line: source.slice(0, tag.index).split(LINE_BREAK).length };
    }
  }
  return null;
}

// The SFC compiler's own runtime-helper imports. The JSX compiler rejects any
// authored binding that is spelled like one of its helpers, and these are the
// same `vue` exports under the same names, so they are set aside while the
// JSX is lowered and merged with the JSX helper imports afterwards.
const HELPER_IMPORT = /^import \{ ([^{}\n]+) \} from (["'])vue\2;?[ \t]*$/my;
const HELPER_SPECIFIER = /^[\w$]+ as (_[\w$]+)$/;
const HELPER_PLACEHOLDER = /\/\*vize-sfc-helpers:\d+\*\//g;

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

// Only match a helper line at an import token. A template literal or comment
// can contain the exact same line, including its leading and trailing newlines.
function* helperImports(code: string, tokenize: Host["tokenize"]) {
  const last = code.lastIndexOf("import { ");
  if (last < 0) return;
  let start = 0;
  for (const { type, value } of tokenize(code, { jsx: true })) {
    if (type === "IdentifierName" && value === "import") {
      HELPER_IMPORT.lastIndex = start;
      const match = HELPER_IMPORT.exec(code);
      const specifiers = match && helperSpecifiers(match[1]);
      if (specifiers) yield { start, end: HELPER_IMPORT.lastIndex, specifiers };
    }
    start += value.length;
    if (start > last) return;
  }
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
export function authoredJsxErrors(
  filePath: string,
  source: string,
  parseSfc: ParseSfc,
  diagnose: (script: string) => readonly SfcErrorDetail[] | undefined,
): SfcErrorDetail[] {
  const { script, scriptSetup } = parseSfc(source, { filename: filePath });
  // The parser's offsets are UTF-8 bytes.
  const bytes = Buffer.from(source);
  const errors: SfcErrorDetail[] = [];
  for (const block of [script, scriptSetup]) {
    if (!block) continue;
    const { start, end } = block.loc;
    const authored = blank(bytes.toString("utf8", 0, start)) + bytes.toString("utf8", start, end);
    errors.push(...(diagnose(authored) ?? []));
  }
  return errors;
}

/**
 * Both hosts assemble the SFC first. Keep generated imports and the Vapor
 * suffix out of the native JSX pass. The returned map targets the assembled
 * module so each host can chain it into its existing source map pipeline.
 */
export function lowerSfcJsx(
  {
    filePath,
    source,
    script,
    emitted,
    compiled,
    ssr,
    settings,
  }: {
    filePath: string;
    source: string;
    script: SfcJsxScript;
    emitted: { code: string; map: SourceMapV3 | null };
    compiled: { code: string; scopeId: string; hasScoped: boolean };
    ssr: boolean;
    settings: JsxSettings;
  },
  host: Host,
): Output {
  // Reserve markers already present in strings, comments or other authored text.
  const reserved = new Set(emitted.code.match(HELPER_PLACEHOLDER));
  const setAside = new Map<string, [string, string][]>();
  let next = 0;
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
  const body = emitted.code.slice(0, end);
  let masked = "";
  let offset = 0;
  for (const entry of helperImports(body, host.tokenize)) {
    let placeholder: string;
    do {
      placeholder = `/*vize-sfc-helpers:${next++}*/`;
    } while (reserved.has(placeholder));
    setAside.set(placeholder, entry.specifiers);
    masked += body.slice(offset, entry.start) + placeholder;
    offset = entry.end;
  }
  masked += body.slice(offset);

  // A problem that has no place in the authored script points at its block.
  const where = `in <script lang="${script.lang}"> (line ${script.line})`;
  // Server render functions consume VNodes. Vapor JSX requires a DOM.
  const options: CompileOptions = {
    jsxMode: ssr ? "vdom" : settings.jsxMode,
    jsxCompat: settings.jsxCompat,
    vapor: ssr ? false : (settings.vapor ?? false),
    ssr,
    lang: script.lang,
    sourceMap: emitted.map !== null,
    hostScope:
      generated && compiled.hasScoped
        ? { component: "_sfc_main", scopeId: `data-v-${compiled.scopeId}` }
        : undefined,
  };
  const lowered = host.compile(masked, options);
  if ("errors" in lowered) {
    const authored = authoredJsxErrors(filePath, source, host.parseSfc, (code) => {
      const result = host.compile(code, { ...options, sourceMap: false, hostScope: undefined });
      return "errors" in result ? result.errorDetails : undefined;
    });
    const details = lowered.errors.map((diagnostic) => {
      const index = authored.findIndex(({ message }) => message === diagnostic);
      return authored.splice(index, index < 0 ? 0 : 1)[0] ?? { message: `${diagnostic} ${where}` };
    });
    return host.fail(details);
  }

  if (setAside.size === 0) return { ...lowered, code: lowered.code + suffix };

  // What remains of this pattern is the JSX compiler's helper preamble.
  const imported = new Map<string, string>();
  for (const { specifiers } of helperImports(lowered.code, host.tokenize)) {
    for (const [specifier, local] of specifiers) imported.set(local, specifier);
  }
  // A same-line substitution, so the lowered map still holds.
  const code = lowered.code.replace(HELPER_PLACEHOLDER, (placeholder) => {
    const specifiers = setAside.get(placeholder);
    if (!specifiers) return placeholder;
    const kept: string[] = [];
    for (const [specifier, local] of specifiers) {
      const preamble = imported.get(local);
      if (preamble === undefined) kept.push(specifier);
      // An authored import can share a helper's local name, such as
      // `ref as _createElementVNode`. Dropping it would rebind every authored
      // use to the helper, so only the identical import is merged.
      else if (preamble !== specifier) {
        return host.fail(
          `\`${specifier}\` from "vue" binds \`${local}\`, which JSX lowering imports as \`${preamble}\`; rename the local ${where}`,
        );
      }
    }
    return kept.length > 0 ? `import { ${kept.join(", ")} } from "vue"` : "";
  });

  return { ...lowered, code: code + suffix };
}
