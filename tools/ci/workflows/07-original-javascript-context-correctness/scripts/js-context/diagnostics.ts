import { existsSync, lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompileCase } from "./protocol.ts";
import { linkedElf } from "./linked.ts";
import type { Result } from "./custody.ts";
import { array, equal, invariant, natural, parse, record, text, utf8 } from "./values.ts";
function point(bytes: Buffer, offset: number): { line: number; column: number } {
  invariant(offset <= bytes.length, "Diagnostic range inside actual fixture");
  const before = bytes.subarray(0, offset),
    value = utf8(before);
  const lines = value.split("\n"),
    last = lines.at(-1);
  invariant(last !== undefined, "Position line");
  return { line: lines.length, column: [...last].length + 1 };
}
export function validateCompiler(
  result: Result,
  item: CompileCase,
  fixture: string,
  emitted: string,
  positive: boolean,
): unknown {
  invariant(result.stdout.length === 0, "rustc metadata compiler stdout must be empty");
  const messages = utf8(result.stderr).trim();
  const diagnostics =
    messages === ""
      ? []
      : messages
          .split("\n")
          .map((line) => record(parse(Buffer.from(line)), "complete Rust diagnostic"));
  for (const row of diagnostics) {
    invariant(row.$message_type === "diagnostic", "Only actual rustc diagnostic messages");
    text(row.message, "engine message");
    array(row.spans, "all spans");
    array(row.children, "all child diagnostics");
    invariant(
      ["error", "warning", "note", "help", "failure-note"].includes(text(row.level, "level")),
      "Known engine level",
    );
  }
  const flattened: Record<string, unknown>[] = [];
  const walk = (row: Record<string, unknown>, depth: number): void => {
    invariant(depth <= 64, "Bounded diagnostic recursion");
    text(row.message, "diagnostic message");
    invariant(
      ["error", "warning", "note", "help", "failure-note"].includes(text(row.level, "level")),
      "Known diagnostic level",
    );
    array(row.spans, "all diagnostic spans");
    flattened.push(row);
    for (const child of array(row.children, "all nested diagnostics"))
      walk(record(child, "child diagnostic"), depth + 1);
  };
  for (const row of diagnostics) walk(row, 0);
  const errors = flattened.filter((row) => row.level === "error");
  if (positive) {
    invariant(
      result.status.exitCode === 0 &&
        errors.length === 0 &&
        existsSync(emitted) &&
        lstatSync(emitted).isFile() &&
        !lstatSync(emitted).isSymbolicLink() &&
        lstatSync(emitted).size > 0,
      "Real positive linked compiler artifact/exit required",
    );
    linkedElf(emitted);
    return diagnostics;
  }
  const summary = errors.filter((row) =>
    /^aborting due to \d+ previous errors?(?:; \d+ warnings? emitted)?$/.test(
      text(row.message, "summary"),
    ),
  );
  const actual = errors.filter((row) => !summary.includes(row));
  invariant(
    result.status.exitCode === 1 &&
      !existsSync(emitted) &&
      summary.length === 1 &&
      actual.length === 1,
    "One exact target compiler rejection and no emitted metadata",
  );
  const diagnostic = actual[0],
    ending = summary[0];
  invariant(diagnostic !== undefined && ending !== undefined, "Actual error + summary");
  invariant(
    ending.code === null &&
      array(ending.spans, "summary spans").length === 0 &&
      /^aborting due to 1 previous error(?:; \d+ warnings? emitted)?$/.test(
        text(ending.message, "summary"),
      ),
    "Exact one-error compiler abort summary",
  );
  const code =
    diagnostic.code === null ? null : text(record(diagnostic.code, "diagnostic code").code, "code");
  equal(
    code,
    item.expectedCode,
    "Specific ownership rejection code; dependency errors cannot qualify",
  );
  if (item.expectedMessage !== null)
    equal(diagnostic.message, item.expectedMessage, "Specific uncoded lifetime rejection");
  const bytes = readFileSync(fixture),
    source = utf8(bytes),
    target = Buffer.from(item.target);
  const targetStart = bytes.indexOf(target);
  invariant(
    targetStart >= 0 && bytes.indexOf(target, targetStart + 1) === -1,
    "One source-owned target operation",
  );
  const primary = array(diagnostic.spans, "primary spans")
    .map((value) => record(value, "span"))
    .filter((row) => row.is_primary === true);
  invariant(primary.length > 0, "Target error needs a real primary span");
  for (const span of primary) {
    invariant(
      resolve(text(span.file_name, "span file")) === resolve(fixture),
      "Diagnostic belongs to exact physical fixture",
    );
    const start = natural(span.byte_start, "start"),
      end = natural(span.byte_end, "end");
    invariant(
      end > start && start < targetStart + target.length && end > targetStart,
      "Primary span intersects exact rejected operation",
    );
    const first = point(bytes, start),
      last = point(bytes, end);
    equal(
      [span.line_start, span.column_start, span.line_end, span.column_end],
      [first.line, first.column, last.line, last.column],
      "Actual fixture byte/line/column identity",
    );
    const lines = source.split("\n");
    const textRows = array(span.text, "span exact source lines").map((value) =>
      record(value, "source line"),
    );
    invariant(
      first.line === last.line && textRows.length === 1,
      "Bounded target is one original line",
    );
    const row = textRows[0];
    invariant(row !== undefined, "Primary text");
    equal(
      [row.text, row.highlight_start, row.highlight_end],
      [lines[first.line - 1], first.column, last.column],
      "Primary text and highlights exact",
    );
  }
  return diagnostics;
}
