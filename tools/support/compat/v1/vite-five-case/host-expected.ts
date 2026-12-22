/** What the pinned host compilers say of the mistakes, and how Vue 2.7 renders. */
import { babelFrame, codeFrame, mistake, oxcFrame, type Mistake } from "./frames.ts";
import type { ViteHost } from "./hosts.ts";
import type { VitePage } from "./page.ts";
import type { ViteSources, ViteTopology } from "./plan.ts";
import type { ViteServedError } from "./session.ts";

export interface HostFailures {
  negative: Mistake;
  /** The error of the build with the negative source. */
  refused: string;
  malformed: Mistake;
  /** The error of the live session after the malformed edit. */
  served: ViteServedError;
}

export function hostFailures(
  host: ViteHost,
  { negative: wrong, malformed: broken }: ViteSources,
  topology: ViteTopology,
  /** The component, as reported and relative to the project's root. */
  { file, local }: { file: string; local: string },
): HostFailures {
  if (host === "vue-jsx") {
    const negative = mistake(wrong, "", "</i>", "");
    const malformed = mistake(broken, "{count.value + ", "}", "");
    // Babel counts columns from zero.
    const message = (source: string, { line, column, offset }: Mistake, text: string) =>
      `unknown: ${text} (${line}:${column})\n\n${babelFrame(source, offset)}`;
    const closing = "Expected corresponding JSX closing tag for <button>.";
    return {
      negative,
      refused: [
        "Build failed with 1 error:",
        "",
        `[plugin vite:vue-jsx] ${file}:${negative.line}:${negative.column}`,
        `SyntaxError: ${message(wrong, negative, closing)}`,
      ].join("\n"),
      malformed,
      served: {
        plugin: "vite:vue-jsx",
        message: message(broken, malformed, "Unexpected token"),
        id: file,
        frame: malformed.frame,
        loc: { line: malformed.line, column: malformed.column, index: malformed.offset },
      },
    };
  }
  if (host === "vue-jsx-vapor") {
    // The host passes an unreadable module on, and Vite's own transform refuses it.
    const negative = mistake(wrong, "class= ", "title", "");
    const malformed = mistake(broken, "{count.value + ", "}", "");
    return {
      negative,
      refused: `Build failed with 1 error:\n\n[builtin:vite-transform] Unexpected token\n${oxcFrame(wrong, negative, local)}`,
      malformed,
      served: {
        plugin: "vite:oxc",
        message: `Transform failed with 1 error:\n\n[PARSE_ERROR] Unexpected token\n${oxcFrame(broken, malformed, local)}`,
        id: file,
        frame: "",
        loc: undefined,
      },
    };
  }
  const negative = mistake(wrong, "; const ", "count", "");
  const { line, column } = negative;
  const lines = codeFrame(wrong, negative.offset, 1).frame.split("\n");
  // Vue 2.7 counts a CRLF as one character, so its caret slips one column a line.
  const slip = topology === "crlf" ? " ".repeat(line - 1) : "";
  const frame = lines.map((text) => text.replace(/^( {3}\| +)\^$/u, `$1${slip}^`)).join("\n");
  return {
    negative,
    refused: `[@vue/compiler-sfc] Identifier 'count' has already been declared. (${line}:${column})\n\n${file}\n${frame}`,
    malformed: mistake(broken, "{{ ", "count +", ""),
    served: {
      plugin: "vite:vue2",
      // Vue 2.7 names the expression and no place.
      message: `invalid expression: Unexpected token ')' in\n\n    _s(label)+" "+_s(count +)\n\n  Raw expression: {{ label }} {{ count + }}\n`,
      id: file,
      frame: "",
      loc: undefined,
    },
  };
}

/** Vue 2.7 writes the class last and has one root. */
export function vue2Page(scope: string, boundary: boolean): VitePage {
  const render = (count: number) => {
    const label = boundary ? "default" : "hit";
    const button = `<button ${scope}="" title="雪🌸" class="probe">雪🌸 ${label} ${count}</button>`;
    if (!boundary) return button;
    const text =
      count > 1
        ? `<p ${scope}="" class="probe">&lt;/div&gt; {{ raw }}</p>`
        : `<p ${scope}="">idle</p>`;
    return `<div ${scope}="">${button}${text}</div>`;
  };
  return { mounted: render(1), clicked: render(2), unmounted: "", warnings: [] };
}
