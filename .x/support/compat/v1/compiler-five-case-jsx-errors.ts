import assert from "node:assert/strict";
import type { JsxNativeCall } from "./compiler-five-case-jsx.ts";
import type { CompilerOracle } from "./compiler-five-case-validation.ts";

type Observation = CompilerOracle["observations"][number];

interface Place {
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

/** The authored mistake of each refusal, right after `before`. */
const MISTAKES: Readonly<Record<string, { before: string; mistake: string; message: string }>> = {
  negative: {
    before: "{count.value}</",
    mistake: "em",
    message: "Expected corresponding JSX closing tag for 'span'.",
  },
  "malformed-edit": { before: "{count.value + ", mistake: "}", message: "Unexpected token" },
};

function place(source: string, kind: string): Place {
  const { before, mistake, message } = MISTAKES[kind]!;
  const start = source.indexOf(before + mistake);
  assert.ok(start >= 0, `missing ${kind} mistake`);
  assert.equal(source.indexOf(before + mistake, start + 1), -1, `ambiguous ${kind} mistake`);
  const lines = source.slice(0, start + before.length).split("\n");
  const line = lines.length;
  const column = lines.at(-1)!.length;
  return { message, line, column, endLine: line, endColumn: column + mistake.length };
}

/** Everything but the script's own text, blanked out where it stands. */
function onlyScript(source: string): string {
  const start = source.indexOf(">") + 1;
  const end = source.lastIndexOf("</script>");
  assert.ok(start > 0 && end > start);
  return source.slice(0, start).replace(/[^\r\n]/g, " ") + source.slice(start, end);
}

function frame(source: string, { line, column, endColumn }: Place): string {
  const text = source.split(/\r?\n/u);
  return text
    .flatMap((content, index) => {
      if (Math.abs(index + 1 - line) > 2) return [];
      const row = `${String(index + 1).padEnd(3)}|  ${content}`;
      return index + 1 === line
        ? [row, `   |  ${" ".repeat(column)}${"^".repeat(endColumn - column)}`]
        : [row];
    })
    .join("\n");
}

/**
 * The place of a refused row's error, wherever it has to appear: in the module
 * the binding was given, in the authored script the plugin compiles once more
 * to find it there, and in the plugin's error.
 */
export function locatedJsxFailure(
  { case: kind, source, filename }: Pick<Observation, "case" | "source" | "filename">,
  call: JsxNativeCall,
) {
  const { message } = MISTAKES[kind]!;
  const script = onlyScript(source);
  const authored = place(source, kind);
  const { line, column } = authored;
  const authoredCall: JsxNativeCall = {
    source: script,
    options: { ...call.options, sourceMap: false },
    result: {
      code: kind === "negative" ? "" : script,
      errors: [message],
      errorDetails: [place(script, kind)],
      warnings: [],
      scopedStyles: [],
    },
    failure: null,
  };
  return {
    errorDetails: [place(call.source, kind)],
    authoredCall,
    failure: {
      name: "VizeSfcCompileError",
      message: `[vize] Compilation failed in ${filename}:\n  - ${message} (${line}:${column + 1})`,
      filePath: filename,
      diagnostics: [message],
      details: [authored],
      id: filename,
      loc: { file: filename, line, column },
      frame: frame(source, authored),
    },
  };
}

/** The capture of the released image, with the places that JSX errors have since gained. */
export function locateJsxErrors(captured: CompilerOracle): CompilerOracle {
  const oracle = structuredClone(captured);
  for (const row of oracle.observations) {
    if (!row.jsx?.nativeFailure) continue;
    const call = row.jsx.nativeCalls[0]!;
    const { errorDetails, authoredCall, failure } = locatedJsxFailure(row, call);
    call.result!.errorDetails = errorDetails;
    row.jsx.nativeCalls.push(authoredCall);
    row.jsx.nativeFailure = failure;
  }
  return oracle;
}
