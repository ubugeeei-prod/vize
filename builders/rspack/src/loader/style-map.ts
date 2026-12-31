import type { LoaderContext } from "@rspack/core";
import { parseSfc } from "@vizejs/native";
import { diffWordsWithSpace } from "diff";
import sources from "webpack-sources";
import { parseSourceMap } from "../shared/source-map.ts";

export type StyleMap = Parameters<ReturnType<LoaderContext<unknown>["async"]>>[2];

/** Keep the preprocessor's sources and the exact range of the requested SFC block. */
export function styleMap(
  filename: string,
  source: string,
  input: StyleMap,
  code: string,
  index?: number,
): string | undefined {
  const json = input == null || typeof input === "string" ? input : JSON.stringify(input);
  if (input != null && !parseSourceMap(json)) return;
  const original = json
    ? new sources.SourceMapSource(source, filename, json)
    : new sources.OriginalSource(source, filename);
  const edited = new sources.ReplaceSource(original);
  let offset = 0;
  let css = source;
  if (index !== undefined) {
    const style = parseSfc(source, { filename }).styles[index];
    if (!style) return;
    // The parser counts UTF-8 bytes. webpack-sources uses UTF-16 offsets.
    offset = Buffer.from(source).subarray(0, style.loc.start).toString().length;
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
  return map ? JSON.stringify(map) : undefined;
}
