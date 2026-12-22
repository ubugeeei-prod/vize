/**
 * A failed SFC compile, as a bundler shows it.
 *
 * The native compiler reports `errors` as message strings; a template error's
 * string is the whole rendered error list. `errorDetails` carries the same
 * errors one by one with their place in the source, which is what the dev
 * overlay and the terminal need: the message a person reads, the file, the
 * line and column, and the code around them.
 */

/** What ends a line in the native binding's positions. */
export const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;

/** One compile error. Lines count from 1, columns from 0 in UTF-16 code units. */
export interface SfcErrorDetail {
  message: string;
  code?: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

export interface CompileErrorPlace {
  /** What the diagnostics report, error by error. Older native bindings send none. */
  details?: readonly SfcErrorDetail[];
  /** The file's text, for the code frame. */
  source?: string;
}

/**
 * `details` for a reader of the file itself. The positions count in the text
 * the compiler received; once `src` blocks were inlined into it, they no
 * longer name a place in the file and are dropped.
 */
export function fileErrorDetails(
  details: readonly SfcErrorDetail[] | undefined,
  compiledSource: string,
  fileSource: string,
): SfcErrorDetail[] | undefined {
  if (!details) return undefined;
  if (compiledSource === fileSource) return [...details];
  return details.map(({ message, code }) => ({ message, ...(code === undefined ? {} : { code }) }));
}

function located(detail: SfcErrorDetail): detail is SfcErrorDetail & { line: number } {
  return detail.line !== undefined;
}

export function formatCompileErrorMessage(
  filePath: string,
  diagnostics: readonly string[],
  details?: readonly SfcErrorDetail[],
): string {
  const lines = details?.length
    ? details.map((detail) =>
        located(detail)
          ? `${detail.message} (${detail.line}:${(detail.column ?? 0) + 1})`
          : detail.message,
      )
    : diagnostics;
  return `[vize] Compilation failed in ${filePath}:\n${lines.map((line) => `  - ${line}`).join("\n")}`;
}

/** The lines around an error, with its span underlined, in Vite's frame layout. */
export function codeFrame(source: string, detail: SfcErrorDetail): string | undefined {
  if (!located(detail)) return undefined;
  const lines = source.split(LINE_BREAK);
  const index = detail.line - 1;
  const text = lines[index];
  if (text === undefined) return undefined;
  const column = Math.min(detail.column ?? 0, text.length);
  const end =
    detail.endLine === detail.line && detail.endColumn !== undefined
      ? Math.min(detail.endColumn, text.length)
      : text.length;
  const frame: string[] = [];
  for (let line = Math.max(index - 2, 0); line <= Math.min(index + 2, lines.length - 1); line++) {
    const label = String(line + 1);
    frame.push(`${label}${" ".repeat(Math.max(3 - label.length, 0))}|  ${lines[line]}`);
    if (line === index) {
      frame.push(`   |  ${" ".repeat(column)}${"^".repeat(Math.max(end - column, 1))}`);
    }
  }
  return frame.join("\n");
}

export class VizeSfcCompileError extends Error {
  readonly filePath: string;
  readonly diagnostics: readonly string[];
  readonly details?: readonly SfcErrorDetail[];
  /** Vite and Rollup read `id`, `loc` and `frame` off a plugin's error. */
  readonly id: string;
  readonly loc?: { file: string; line: number; column: number };
  readonly frame?: string;

  constructor(filePath: string, diagnostics: readonly string[], place: CompileErrorPlace = {}) {
    super(formatCompileErrorMessage(filePath, diagnostics, place.details));
    this.name = "VizeSfcCompileError";
    this.filePath = filePath;
    this.diagnostics = diagnostics;
    if (place.details) this.details = place.details;
    this.id = filePath;
    const first = place.details?.find(located);
    if (first) {
      this.loc = { file: filePath, line: first.line, column: first.column ?? 0 };
      const frame = place.source === undefined ? undefined : codeFrame(place.source, first);
      if (frame !== undefined) this.frame = frame;
    }
  }
}
