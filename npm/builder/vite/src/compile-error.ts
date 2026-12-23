/**
 * A failed SFC compile, as a bundler shows it.
 *
 * The native compiler reports `errors` as message strings; a template error's
 * string is the whole rendered error list. `errorDetails` carries the same
 * errors one by one with their place in the source, which is what the dev
 * overlay and the terminal need: the message a person reads, the file, the
 * line and column, and the code around them.
 */

import { codeFrame, errorLines, located, type SfcErrorDetail } from "../../shared/code-frame.ts";

export { codeFrame, LINE_BREAK, type SfcErrorDetail } from "../../shared/code-frame.ts";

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

export function formatCompileErrorMessage(
  filePath: string,
  diagnostics: readonly string[],
  details?: readonly SfcErrorDetail[],
): string {
  const lines = details?.length ? errorLines(details) : diagnostics;
  return `[vize] Compilation failed in ${filePath}:\n${lines.map((line) => `  - ${line}`).join("\n")}`;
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
