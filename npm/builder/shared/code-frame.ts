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

export function located(detail: SfcErrorDetail): detail is SfcErrorDetail & { line: number } {
  return detail.line !== undefined;
}

/** One line per error, with its place where the compiler gave one. */
export function errorLines(details: readonly SfcErrorDetail[]): string[] {
  return details.map((detail) =>
    located(detail)
      ? `${detail.message} (${detail.line}:${(detail.column ?? 0) + 1})`
      : detail.message,
  );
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
