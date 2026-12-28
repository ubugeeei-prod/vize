import { parseSfc } from "@vizejs/native";
import { parseSync, Visitor, type Node } from "oxc-parser";
import type { MappedModule } from "../shared/source-map.ts";
import { rebaseSrcRequest } from "../shared/src-request.ts";

/** Edit authored module specifiers only, preserving the external script's source map. */
export function rebaseScriptImports(source: MappedModule, filename: string, owner: string): void {
  const sfc = parseSfc(source.code, { filename: owner });
  const script = sfc.script ?? sfc.scriptSetup;
  if (!script) return;
  const offset = Buffer.from(source.code).subarray(0, script.loc.start).toString().length;
  const edits: { start: number; end: number; text: string }[] = [];
  function collect(node: Node | null | undefined) {
    if (node?.type !== "Literal" || typeof node.value !== "string") return;
    const request = rebaseSrcRequest(node.value, filename, owner);
    if (request !== node.value) {
      edits.push({
        start: offset + node.start,
        end: offset + node.end,
        text: JSON.stringify(request),
      });
    }
  }
  const { program } = parseSync(filename, script.content);
  new Visitor({
    ImportDeclaration: (node) => collect(node.source),
    ExportNamedDeclaration: (node) => collect(node.source),
    ExportAllDeclaration: (node) => collect(node.source),
    ImportExpression: (node) => collect(node.source),
  }).visit(program);
  for (const { start, end, text } of edits.reverse()) source.replace(start, end, text);
}
