import type { LoaderContext } from "@rspack/core";
import { parseSfc } from "@vizejs/native";
import { diffWordsWithSpace } from "diff";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import sources from "webpack-sources";
import { parseSourceMap } from "../shared/source-map.ts";

export type StyleMap = Parameters<ReturnType<LoaderContext<unknown>["async"]>>[2];

type StyleModule = LoaderContext["_module"];

// A preprocessor can create a new map from the extracted text, ignoring
// its input map. The module belongs to this one request, including its block
// index. A filename key would mix concurrent blocks and separate compilations.
interface ExtractedBlock {
  code: string;
  map: string;
  source: string;
  css: string;
  line: number;
  column: number;
}
const extracted = new WeakMap<StyleModule, ExtractedBlock>();

function sourcePath(name: string): string | undefined {
  if (name.startsWith("file:")) {
    try {
      const url = new URL(name);
      name = fileURLToPath(url, { windows: !!url.host || /^\/[a-z]:\//i.test(url.pathname) });
    } catch {
      return;
    }
  }
  return posix.normalize(name.replaceAll("\\", "/"));
}

// A preprocessor may read the full SFC back for sourcesContent but emit
// coordinates in the extracted text. Compare the mapped spans in both spaces.
// If neither interpretation wins, preserve the supplied map.
function blockSource(source: string, filename: string, json: string, block: ExtractedBlock) {
  const path = sourcePath(filename);
  let target: string | undefined;
  let index = -1;
  let relative: string[] | undefined;
  let absolute: string[] | undefined;
  let blockMatch = false;
  let fileMatch = false;
  new sources.SourceMapSource(source, filename, json).streamChunks(
    { columns: true },
    (chunk, _line, _column, i, line, column) => {
      if (i !== index || !chunk?.trim() || !relative || !absolute || fileMatch) return;
      const local = relative[line - 1]?.slice(column);
      const col = line === block.line ? column - block.column : column;
      const original = col < 0 ? undefined : absolute[line - block.line]?.slice(col);
      if (!local && !original) return;
      if (!local || !original) {
        if (local) blockMatch = true;
        else fileMatch = true;
        return;
      }
      // Overlapping line ranges (e.g. after blank lines or variables).
      const token = chunk.match(/^[^\s{;]+/u)?.[0];
      if (!token || local.startsWith(token) === original.startsWith(token)) return;
      if (local.startsWith(token)) blockMatch = true;
      else fileMatch = true;
    },
    (i, name, content) => {
      // webpack-sources supplies the exact identifier it will use for
      // composition, including sourceRoot. Normalize only for comparison.
      if (!name || sourcePath(name) !== path) return;
      if (content === block.code) {
        target = name;
        blockMatch = true;
      } else if (content === block.source) {
        target = name;
        index = i;
        relative = block.code.split("\n");
        absolute = block.css.split("\n");
      }
    },
    () => {},
  );
  return blockMatch && !fileMatch ? target : undefined;
}

export function preprocessorMap(context: LoaderContext, source: string, input: StyleMap): StyleMap {
  const block = extracted.get(context._module);
  if (!block) return input;
  extracted.delete(context._module);
  if (!input || input === block.map) return input;
  const json = typeof input === "string" ? input : JSON.stringify(input);
  if (!parseSourceMap(json)) return input;
  const name = blockSource(source, context.resourcePath, json, block);
  if (!name) return input;
  const combined = new sources.SourceMapSource(source, name, json, block.code, block.map, true);
  const result = combined.map({ columns: true });
  return result ? JSON.stringify(result) : undefined;
}

/** Apply the native comment mask before diffing the printed selectors.
 * Otherwise a selector repeated inside a comment can win the diff. */
export function commentMap(
  filename: string,
  source: string,
  input: StyleMap,
  masked: string,
): StyleMap {
  if (!input || source === masked) return input;
  const json = typeof input === "string" ? input : JSON.stringify(input);
  if (!parseSourceMap(json)) return;
  const edited = new sources.ReplaceSource(new sources.SourceMapSource(source, filename, json));
  let extra = 0;
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf("/*", cursor);
    if (start < 0) break;
    cursor = start + 2;
    // The native pass leaves comment-like text in quoted strings untouched.
    const from = start + extra;
    if (masked.startsWith("/*", from)) continue;
    const end = source.indexOf("*/", cursor);
    cursor = end < 0 ? source.length : end + 2;
    // Native padding is byte-wide. Loader source-map columns are UTF-16.
    const width = Buffer.byteLength(source.slice(start, cursor));
    edited.replace(start, cursor - 1, masked.slice(from, from + width));
    extra += width - (cursor - start);
  }
  const result = edited.map({ columns: true });
  return result ? JSON.stringify(result) : undefined;
}

/** Keep the preprocessor's sources and the exact range of the requested SFC block. */
export function styleMap(
  filename: string,
  source: string,
  input: StyleMap,
  code: string,
  index?: number,
  owner?: StyleModule,
): string | undefined {
  const json = input == null || typeof input === "string" ? input : JSON.stringify(input);
  if (input != null && !parseSourceMap(json)) return;
  const original = json
    ? new sources.SourceMapSource(source, filename, json)
    : new sources.OriginalSource(source, filename);
  const edited = new sources.ReplaceSource(original);
  let startLine = 0;
  let column = 0;
  let offset = 0;
  let css = source;
  if (index !== undefined) {
    const style = parseSfc(source, { filename }).styles[index];
    if (!style) return;
    // The parser counts UTF-8 bytes. webpack-sources uses UTF-16 offsets.
    offset = Buffer.from(source).subarray(0, style.loc.start).toString().length;
    startLine = style.loc.startLine;
    column = offset - source.lastIndexOf("\n", offset - 1) - 1;
    css = style.content;
    const end = offset + css.length;
    if (source.slice(offset, end) !== css) return;
    if (offset) edited.replace(0, offset - 1, "");
    if (end < source.length) edited.replace(end, source.length - 1, "");
  }

  // Apply all edits to one source. Slicing the entire map once per inserted
  // attribute scales poorly for stylesheets with many selectors.
  if (css !== code) {
    const changes = diffWordsWithSpace(css, code, { maxEditLength: 10_000, timeout: 100 });
    if (!changes) return;
    for (const { added, removed, value } of changes) {
      if (added) {
        edited.insert(offset, value);
      } else {
        if (removed) edited.replace(offset, offset + value.length - 1, "");
        offset += value.length;
      }
    }
  }
  const map = edited.map({ columns: true });
  if (!map) return;
  const result = JSON.stringify(map);
  if (owner && index !== undefined) {
    extracted.set(owner, { code, map: result, line: startLine, column, source, css });
  }
  return result;
}
