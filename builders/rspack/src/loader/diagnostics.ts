import { parseSfc } from "@vizejs/native";
import { codeFrame, LINE_BREAK, type SfcErrorDetail } from "../../../shared/code-frame.ts";

type Source = { filename: string; content: string };
export type ExternalBlocks = { script?: Source; template?: Source };

interface Failure {
  errors: string[];
  errorDetails?: SfcErrorDetail[];
}

/**
 * A position in the expanded SFC only names the user's file before edits.
 * Match the failing block on the error path, even with source maps disabled.
 * inlineSrcBlock inserts a newline on either side of the external content.
 */
function blockLocator(owner: Source, expanded: string, external: ExternalBlocks) {
  const ranges: { start: number; end: number; offset: number; target: Source }[] = [];
  try {
    const after = parseSfc(expanded, { filename: owner.filename });
    const before = parseSfc(owner.content, { filename: owner.filename });
    for (const key of ["template", "script", "scriptSetup"] as const) {
      const block = after[key];
      const original = before[key];
      if (!block || !original) continue;
      const src = key === "scriptSetup" ? undefined : external[key];
      const { startLine: start, endLine: end } = block.loc;
      ranges.push({
        start,
        end,
        offset: start - (src ? 0 : original.loc.startLine),
        target: src ?? owner,
      });
    }
  } catch {
    // A malformed SFC can itself be the reason the compile failed.
  }

  const lines = expanded.split(LINE_BREAK);
  return (detail: SfcErrorDetail) => {
    const { line, message, code } = detail;
    if (line) {
      for (const { start, end, offset, target } of ranges) {
        if (line < start || line > end) continue;
        const authored = target.content.split(LINE_BREAK)[line - offset - 1];
        // Import rebasing and generated wrappers can also change columns.
        if (authored === undefined || lines[line - 1] !== authored) continue;
        return {
          ...target,
          detail: {
            ...detail,
            line: line - offset,
            endLine: detail.endLine && detail.endLine - offset,
          },
        };
      }
    }
    // Do not show a generated position against unrelated text in the owner.
    return { ...owner, detail: { message, code } satisfies SfcErrorDetail };
  };
}

/** One failing callback carries every native diagnostic, including older text-only errors. */
export function compilationError(
  filename: string,
  content: string,
  { errors, errorDetails }: Failure,
  expanded = content,
  external: ExternalBlocks = {},
): Error {
  const header = `[vize] Compilation failed for ${filename}:\n`;
  if (!errorDetails?.length) return new Error(header + errors.join("\n"));
  const locate =
    expanded === content ? undefined : blockLocator({ filename, content }, expanded, external);
  const messages = errorDetails.map((error) => {
    const original = locate?.(error) ?? { filename, content, detail: error };
    const detail: SfcErrorDetail = original.detail;
    const position = detail.line ? `:${detail.line}:${(detail.column ?? 0) + 1}` : "";
    const label = detail.code ? ` [${detail.code}]` : "";
    const frame = codeFrame(original.content, detail);
    return `${original.filename}${position}${label} ${detail.message}${frame ? "\n" + frame : ""}`;
  });
  return new Error(header + messages.join("\n"));
}
