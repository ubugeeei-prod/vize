import { parseSfc } from "@vizejs/native";
import { findSfcSrcBlock } from "../../../shared/sfc-src.ts";
import { codeFrame, LINE_BREAK, type SfcErrorDetail } from "../../../shared/code-frame.ts";

type Source = { filename: string; content: string };
export type ExternalBlocks = { script?: Source; template?: Source };

interface Failure {
  errors: string[];
  errorDetails?: SfcErrorDetail[];
}

// SFC offsets are UTF-8 bytes. Parser line numbers count LF only, while
// diagnostics and frames also count lone CR, U+2028 and U+2029.
function lineAt(bytes: Buffer, offset: number) {
  return bytes.toString("utf8", 0, offset).split(LINE_BREAK).length;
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
    const input = Buffer.from(expanded);
    const authored = Buffer.from(owner.content);
    // Use the exact opening tag chosen for inlining. A neighboring script
    // setup block can have identical text without belonging to the src file.
    const scriptStart = external.script
      ? findSfcSrcBlock(() => before, owner.filename, owner.content, "script")?.tagStart
      : undefined;
    for (const key of ["template", "script", "scriptSetup"] as const) {
      const block = after[key];
      const original = before[key];
      if (!block || !original) continue;
      const src =
        key === "template"
          ? external.template
          : original.loc.tagStart === scriptStart
            ? external.script
            : undefined;
      const start = lineAt(input, block.loc.start);
      ranges.push({
        start,
        end: lineAt(input, block.loc.end),
        offset: start - (src ? 0 : lineAt(authored, original.loc.start)),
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
