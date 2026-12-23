/** How each compiler draws the place of a mistake in the authored source. */
import { replaceOnce } from "./plan.ts";

export interface Mistake {
  message: string;
  /** One-based line, zero-based UTF-16 column. */
  line: number;
  column: number;
  /** Offset and length of the refused text. */
  offset: number;
  length: number;
  frame: string;
}

const place = (source: string, offset: number) => {
  const before = source.slice(0, offset).split(/\r?\n/u);
  return { line: before.length, column: before.at(-1)!.length, text: source.split(/\r?\n/u) };
};

/** Vite's code frame for `length` columns at `offset`: two lines each side. */
export function codeFrame(source: string, offset: number, length: number) {
  const { line, column, text } = place(source, offset);
  const frame: string[] = [];
  for (let at = Math.max(1, line - 2); at <= Math.min(text.length, line + 2); at++) {
    frame.push(`${String(at).padEnd(3)}|  ${text[at - 1]}`.trimEnd());
    if (at === line) frame.push(`   |  ${" ".repeat(column)}${"^".repeat(length)}`);
  }
  return { line, column, frame: frame.join("\n") };
}

/**
 * The mistake is `text`, whose one place in the source is right after `before`.
 * Without a text it is the place itself, which a frame marks with one caret.
 */
export function mistake(source: string, before: string, text: string, message: string): Mistake {
  const offset = replaceOnce(source, before + text, "").start + before.length;
  const length = Math.max(1, text.length);
  const { line, column, frame } = codeFrame(source, offset, length);
  const placed = `${message} (${line}:${column + 1})`;
  return { message: placed, line, column, offset, length, frame };
}

/** Babel's code frame: two lines above, three below, one caret. */
export function babelFrame(source: string, offset: number): string {
  const { line, column, text } = place(source, offset);
  const last = Math.min(text.length, line + 3);
  const width = String(last).length;
  const frame: string[] = [];
  for (let at = Math.max(1, line - 2); at <= last; at++) {
    const gutter = `${at === line ? ">" : " "} ${String(at).padStart(width)} |`;
    frame.push(`${gutter} ${text[at - 1]}`.trimEnd());
    if (at === line) frame.push(`  ${" ".repeat(width)} | ${" ".repeat(column)}^`);
  }
  return frame.join("\n");
}

/** Oxc's boxed frame, for a mistake with only single-width text before it. */
export function oxcFrame(source: string, { offset, length }: Mistake, file: string): string {
  const { line, column, text } = place(source, offset);
  const gutter = " ".repeat(String(line).length + 2);
  const middle = Math.floor(length / 2);
  const rest = length - middle - 1;
  const indent = " ".repeat(column);
  return [
    `${gutter}╭─[ ${file}:${line}:${column + 1} ]`,
    `${gutter}│`,
    ` ${line} │ ${text[line - 1]}`,
    `${gutter}│ ${indent}${"─".repeat(middle)}┬${"─".repeat(rest)}  `,
    `${gutter}│ ${indent}${" ".repeat(middle)}╰${"─".repeat(rest + 2)} `,
    `${"─".repeat(gutter.length)}╯`,
    "",
  ].join("\n");
}
